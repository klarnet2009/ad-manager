/**
 * Shared rules for every route that changes a directory object: find the real
 * object, check its class and scope, keep non-admins away from Tier-0, and
 * write one audit row for the success or the failure.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { z } from 'zod';
import { FeatureFlags, LDAPSearchBases, UserAccountControlFlags } from '@/lib/config';
import { withLdap } from '@/lib/ldap/client';
import { escapeLDAPFilter } from '@/lib/ldap/queries';
import { domainRootDn } from '@/lib/ldap/utils';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import { isDomainControllerAccount, isTier0Dn } from '@/lib/services/tier0.service';
import type { SessionUser } from '@/lib/types';
import { ConfirmationError, validateConfirmation } from '@/lib/utils/confirmation';
import { isDnInUserScope, isInDomainControllersOu, isSameDn } from '@/lib/utils/dn-scope';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { objectIdSchema } from '@/lib/utils/input-validator';
import { hasPermission } from '@/lib/utils/rbac';
import { getClientIP } from '@/lib/utils/request';

/** An error with a status and a message that are safe to return to the client. */
export class RouteError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'RouteError';
  }
}

export function errorText(error: unknown, context: string): string {
  return error instanceof RouteError || error instanceof ConfirmationError
    ? error.message
    : getSafeErrorMessage(error, context);
}

export function errorResponse(error: unknown, context: string): NextResponse {
  const status = error instanceof RouteError ? error.status : 400;
  return NextResponse.json({ error: errorText(error, context) }, { status });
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
  if (!result.success) throw new RouteError(result.error.issues[0].message, 400);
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

/** Resolve a DN or a name to the object's own DN, or throw 400, 403, 404 or 409. */
export async function resolveTarget(kind: TargetKind, rawId: string): Promise<DirectoryTarget> {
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
        attributes: ['cn', 'ou', 'displayName', 'sAMAccountName', 'userAccountControl'],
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
  return {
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

/** Only admins may move objects into OU=Domain Controllers, whose policies apply to every DC. */
export function assertMayMoveTo(user: SessionUser, containerDn: string): void {
  if (user.role !== 'admin' && isInDomainControllersOu(containerDn)) {
    throw new RouteError('Only an administrator may move objects into Domain Controllers', 403);
  }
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
    throw new RouteError('This user principal name belongs to another account. Choose another one, or ask an administrator', 403);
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
  /** Set when the service records the success itself. */
  failureOnly?: boolean;
}

/** Run one directory write and record its outcome, with the person who did it. */
export async function audited<T>(
  request: NextRequest,
  user: SessionUser,
  event: WriteEvent,
  write: () => Promise<T>
): Promise<T> {
  const { action, objectType, objectName, details, severity, failureOnly, ...options } = event;
  const log = (outcome: AuditOptions) =>
    logAuditEvent(action, objectType, objectName, auditActor(user), {
      ...options,
      performedByDn: user.dn,
      ipAddress: getClientIP(request),
      ...outcome,
    });

  let result: T;
  try {
    result = await write();
  } catch (error) {
    await log({
      details: `Failed: ${details}`,
      severity: 'error',
      success: false,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  if (failureOnly) return result;
  await log({
    // A create returns the new object, whose DN was not known before.
    objectDn: event.objectDn ?? (result as unknown as { dn?: string } | undefined)?.dn,
    details: event.reason ? `${details} (Reason: ${event.reason})` : details,
    severity,
  });
  return result;
}
