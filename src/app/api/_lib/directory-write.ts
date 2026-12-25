/**
 * Shared rules for every route that changes a directory object: find the real
 * object, check its class and scope, keep non-admins away from Tier-0, and
 * write one audit row for the success or the failure.
 */

import { NextRequest, NextResponse } from 'next/server';
import { ZodError, type z } from 'zod';
import { FeatureFlags, LDAPSearchBases, UserAccountControlFlags } from '@/lib/config';
import { withLdap } from '@/lib/ldap/client';
import { DirectoryError, directoryErrorCode } from '@/lib/ldap/errors';
import { escapeLDAPFilter, parseAccountState } from '@/lib/ldap/queries';
import { domainRootDn } from '@/lib/ldap/utils';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import { isDomainControllerAccount, isTier0Dn } from '@/lib/services/tier0.service';
import type { ErrorCode, SessionUser } from '@/lib/types';
import type { AccountState } from '@/lib/utils/account-status';
import { ConfirmationError, validateConfirmation } from '@/lib/utils/confirmation';
import { rdnOf } from '@/lib/utils/dn-helpers';
import { isDnInUserScope, isInDomainControllersOu, isSameDn } from '@/lib/utils/dn-scope';
import { codeForStatus } from '@/lib/utils/error-code';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { objectIdSchema } from '@/lib/utils/input-validator';
import { hasPermission } from '@/lib/utils/rbac';
import { getClientIP } from '@/lib/utils/request';

/** An error with a status and a message that are safe to return to the client. */
export class RouteError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: ErrorCode = codeForStatus(status),
    /** The field of the request that has to change, by its name in the API. */
    readonly field?: string
  ) {
    super(message);
    this.name = 'RouteError';
  }
}

export function errorText(error: unknown, context: string): string {
  if (error instanceof ZodError) return error.issues[0].message;
  return error instanceof RouteError || error instanceof ConfirmationError
    ? error.message
    : getSafeErrorMessage(error, context);
}

/** The code that programs read, for an error answer or for one failed item of a batch. */
export function errorCode(error: unknown): ErrorCode | undefined {
  if (error instanceof ZodError) return 'invalid';
  return error instanceof RouteError || error instanceof ConfirmationError ? error.code : directoryErrorCode(error);
}

/** The answer to a write that failed. A refused write is 400; `code` tells what happened, `field` which value to change. */
export function errorResponse(error: unknown, context: string): NextResponse {
  const code = errorCode(error);
  const field = error instanceof RouteError || error instanceof DirectoryError ? error.field : undefined;
  const status = error instanceof RouteError ? error.status : code === 'name_taken' ? 409 : 400;
  return NextResponse.json({ error: errorText(error, context), ...(code && { code }), ...(field && { field }) }, { status });
}

const READ_STATUS: Partial<Record<ErrorCode, number>> = {
  invalid: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  directory_unavailable: 503,
};

/**
 * The answer to a read that failed: 400 for a bad question, 404 only when the
 * object does not exist, 503 when the directory did not answer. `extra` goes
 * into the body.
 */
export function readErrorResponse(error: unknown, context: string, extra?: Record<string, unknown>): NextResponse {
  const code = errorCode(error);
  const status = error instanceof RouteError ? error.status : (code && READ_STATUS[code]) || 500;
  return NextResponse.json(
    { ...extra, error: errorText(error, context), ...(status !== 500 && code && { code }) },
    { status }
  );
}

/**
 * Read the new state after a write that was saved. When only this read fails,
 * the write must not look failed: `data` is null and a warning says why.
 */
export async function readBack<T>(what: string, read: () => Promise<T>): Promise<{ data: T | null; warnings?: string[] }> {
  try {
    return { data: await read() };
  } catch (error) {
    return { data: null, warnings: [`${what} could not be read again: ${errorText(error, 'Read back')}`] };
  }
}

/** Parse a JSON body with a strict schema, or throw 400 with the first problem. */
export async function parseBody<T>(request: NextRequest, schema: z.ZodType<T>): Promise<T> {
  const result = schema.safeParse(await request.json().catch(() => undefined));
  if (!result.success) {
    const { message, path } = result.error.issues[0];
    throw new RouteError(message, 400, 'invalid', typeof path[0] === 'string' ? path[0] : undefined);
  }
  return result.data;
}

const KINDS = {
  user: {
    label: 'User',
    classFilter: '(objectCategory=person)(objectClass=user)',
    base: () => LDAPSearchBases.users,
    names: (name: string) => `(sAMAccountName=${name})`,
  },
  group: {
    label: 'Group',
    classFilter: '(objectClass=group)',
    base: () => LDAPSearchBases.groups,
    names: (name: string) => `(sAMAccountName=${name})(cn=${name})`,
  },
  computer: {
    label: 'Computer',
    classFilter: '(objectClass=computer)',
    base: () => LDAPSearchBases.computers,
    names: (name: string) => `(sAMAccountName=${name})(sAMAccountName=${name}$)(cn=${name})`,
  },
  ou: {
    label: 'OU',
    classFilter: '(objectClass=organizationalUnit)',
    base: () => process.env.LDAP_BASE_DN ?? '',
    names: (name: string) => `(ou=${name})`,
  },
} as const;

export type TargetKind = keyof typeof KINDS;

export interface DirectoryTarget {
  dn: string;
  /** Display name for the audit log. */
  name: string;
  cn: string;
  samAccountName: string;
  isDomainController: boolean;
  passwordNeverExpires: boolean;
  /** For a user or computer. */
  accountState: AccountState;
  /** Set only while the account is locked. */
  lockedAt: Date | null;
  /** The values of the attributes that were asked for, '' when absent. */
  current: Record<string, string>;
}

/** A route `[id]` value: a DN or a name, percent-encoded or not. */
export function decodeId(raw: string): string {
  // An encoded DN has no '='. A decoded one may contain '%' as an ordinary character.
  if (raw.includes('=')) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Resolve a DN or a name to the object's own DN, or throw 400, 403, 404 or 409.
 * `attributes` are read too, for the "before" part of an audit record.
 */
export async function resolveTarget(kind: TargetKind, rawId: string, attributes: string[] = []): Promise<DirectoryTarget> {
  const { label, classFilter, base, names } = KINDS[kind];
  const id = decodeId(rawId);
  if (!objectIdSchema.safeParse(id).success) {
    throw new RouteError(`Invalid ${label} identifier`, 400);
  }

  const isDn = id.includes('=');
  if (isDn && !isDnInUserScope(id)) {
    throw new RouteError(`${label} is outside the configured directory scope`, 403);
  }

  const { searchEntries: entries } = await withLdap(
    (client) =>
      client.search(isDn ? id : base(), {
        scope: isDn ? 'base' : 'sub',
        filter: isDn ? `(&${classFilter})` : `(&${classFilter}(|${names(escapeLDAPFilter(id))}))`,
        attributes: [
          'cn', 'ou', 'displayName', 'sAMAccountName', 'userAccountControl',
          'accountExpires', 'lockoutTime', 'msDS-User-Account-Control-Computed',
          ...attributes,
        ],
      }),
    { idempotent: true }
  ).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'NoSuchObjectError') {
      throw new RouteError(`${label} not found`, 404);
    }
    throw error;
  });

  if (entries.length === 0) throw new RouteError(`${label} not found`, 404);
  if (entries.length > 1) {
    throw new RouteError(`More than one object is called "${id}". Use its distinguished name`, 409);
  }

  const entry = entries[0];
  const text = (key: string) => {
    const value = entry[key];
    return typeof value === 'string' ? value : '';
  };
  if (!isDnInUserScope(entry.dn)) {
    throw new RouteError(`${label} is outside the configured directory scope`, 403);
  }
  const { accountState, lockedAt } = parseAccountState(entry);
  return {
    accountState,
    lockedAt: lockedAt ?? null,
    current: Object.fromEntries(attributes.map((name) => [name, text(name)])),
    dn: entry.dn,
    name: text('displayName') || text('cn') || text('ou') || text('sAMAccountName') || entry.dn,
    cn: text('cn'),
    samAccountName: text('sAMAccountName'),
    isDomainController: isDomainControllerAccount(text('userAccountControl')),
    passwordNeverExpires: (Number(text('userAccountControl')) & UserAccountControlFlags.DONT_EXPIRE_PASSWORD) !== 0,
  };
}

/** Batches need the feature flag and the permission. The pages also send single deletes to the bulk routes. */
export function assertBulkAllowed(user: SessionUser, itemCount: number): void {
  if (itemCount < 2) return;
  if (!FeatureFlags.enableBulkOperations) {
    throw new RouteError('Bulk operations are turned off (ENABLE_BULK_OPERATIONS)', 403);
  }
  if (!hasPermission(user, 'canBulkOperations')) {
    throw new RouteError('You do not have permission to perform bulk operations', 403);
  }
}

/** Only admins may change Tier-0 objects or anything in OU=Domain Controllers. */
export async function assertMayModify(user: SessionUser, ...dns: string[]): Promise<void> {
  if (user.role === 'admin') return;
  for (const dn of dns) {
    if (isInDomainControllersOu(dn) || (await isTier0Dn(dn))) {
      throw new RouteError('Only an administrator may change privileged (Tier-0) accounts and groups', 403);
    }
  }
}

/** Only admins may put objects into OU=Domain Controllers, whose policies apply to every DC. */
export function assertMayMoveTo(user: SessionUser, containerDn: string): void {
  if (user.role !== 'admin' && isInDomainControllersOu(containerDn)) {
    throw new RouteError('Only an administrator may move objects into Domain Controllers', 403);
  }
}

/** A new or moved account needs a place that exists and holds accounts. AD's own answer does not say which of the two failed. */
export async function assertIsContainer(dn: string): Promise<void> {
  const { searchEntries } = await withLdap(
    (client) =>
      client.search(dn, {
        scope: 'base',
        filter: '(|(objectClass=organizationalUnit)(objectClass=container)(objectClass=domainDNS))',
        attributes: ['1.1'],
      }),
    { idempotent: true }
  ).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'NoSuchObjectError') return { searchEntries: [] };
    throw error;
  });
  if (searchEntries.length === 0) {
    throw new RouteError('The chosen organizational unit does not exist. It may have been renamed or moved', 404);
  }
}

/** The DN of an object after a move. */
export function movedDn(dn: string, newParentDn: string): string {
  return `${rdnOf(dn)},${newParentDn}`;
}

/** The "before and after" of an update, without the fields that already had the new value. */
export function changesFrom(before: Record<string, unknown>, updates: Record<string, unknown>): NonNullable<WriteEvent['changes']> {
  return Object.fromEntries(
    Object.entries(updates)
      .filter(([key, value]) => value !== undefined && value !== (before[key] ?? ''))
      .map(([key, value]) => [key, { old: before[key], new: value }])
  );
}

/**
 * Only admins may give an account a user principal name that another account
 * signs in with. AD also accepts sAMAccountName@suffix, which its own
 * uniqueness check does not cover, and prefers the explicit attribute.
 * The own logon name stays allowed when a computer (`name$`) has it too: AD
 * accepts that name for the account anyway.
 */
export async function assertMayUseUpn(
  user: SessionUser,
  upn: string,
  own: { samAccountName: string; dn?: string }
): Promise<void> {
  if (user.role === 'admin') return;
  const wanted = upn.trim();
  const at = wanted.lastIndexOf('@');
  const logonName = at < 0 ? wanted : wanted.slice(0, at);
  const name = escapeLDAPFilter(logonName);
  const computer = logonName.toLowerCase() === own.samAccountName.toLowerCase() ? '' : `(sAMAccountName=${name}$)`;

  let taken = wanted.toLowerCase() === process.env.LDAP_BIND_DN?.trim().toLowerCase();
  if (!taken) {
    const { searchEntries } = await withLdap(
      (client) =>
        client.search(domainRootDn(), {
          scope: 'sub',
          filter: `(&(objectClass=user)(|(userPrincipalName=${escapeLDAPFilter(wanted)})(sAMAccountName=${name})${computer}))`,
          attributes: ['1.1'],
        }),
      { idempotent: true }
    );
    taken = searchEntries.some((entry) => !own.dn || !isSameDn(entry.dn, own.dn));
  }
  if (taken) {
    throw new RouteError('This user principal name belongs to another account. Choose another one, or ask an administrator', 403, undefined, 'userPrincipalName');
  }
}

/** A delete needs `confirm: true`; a Tier-0 object also needs its name typed. Returns the audit reason. */
export async function confirmDelete(
  body: unknown,
  target: DirectoryTarget,
  defaultReason: string,
  itemCount = 1
): Promise<string> {
  const { reason } = validateConfirmation(body, defaultReason);
  if (await isTier0Dn(target.dn)) {
    if (itemCount > 1) {
      throw new RouteError('Privileged (Tier-0) objects cannot be deleted in bulk. Delete them one at a time', 403);
    }
    validateConfirmation(body, defaultReason, [target.samAccountName, target.cn]);
  }
  return reason;
}

type AuditOptions = NonNullable<Parameters<typeof logAuditEvent>[4]>;

export interface WriteEvent {
  action: Parameters<typeof logAuditEvent>[0];
  objectType: Parameters<typeof logAuditEvent>[1];
  objectName: string;
  objectDn?: string;
  /** Past tense, for example "Deleted group". */
  details: string;
  reason?: string;
  changes?: AuditOptions['changes'];
  severity?: AuditOptions['severity'];
  /** The second object: the group or member, the new DN, or the source of a copy. */
  relatedDn?: string;
  /** Set when the service records the success itself. */
  failureOnly?: boolean;
}

/**
 * Run one directory write and record its outcome, with the person who did it.
 * One write can be several events, for example an edit that also disables the account.
 */
export async function audited<T>(
  request: NextRequest,
  user: SessionUser,
  events: WriteEvent | WriteEvent[],
  write: () => Promise<T>
): Promise<T> {
  const log = async (outcome: (event: WriteEvent) => AuditOptions | null) => {
    for (const event of [events].flat()) {
      const result = outcome(event);
      if (!result) continue;
      const { action, objectType, objectName, objectDn, relatedDn, reason, changes } = event;
      await logAuditEvent(action, objectType, objectName, auditActor(user), {
        objectDn,
        relatedDn,
        reason,
        changes,
        performedByDn: user.dn,
        ipAddress: getClientIP(request),
        ...result,
      });
    }
  };

  let result: T;
  try {
    result = await write();
  } catch (error) {
    await log(({ details }) => ({
      details: `Failed: ${details}`,
      severity: 'error',
      success: false,
      errorMessage: error instanceof Error ? error.message : String(error),
    }));
    throw error;
  }
  await log((event) => event.failureOnly ? null : {
    // A create returns the new object, whose DN was not known before.
    objectDn: event.objectDn ?? (result as unknown as { dn?: string } | undefined)?.dn,
    details: event.reason ? `${event.details} (Reason: ${event.reason})` : event.details,
    severity: event.severity,
  });
  return result;
}
