/**
 * User Service
 * Handles all user-related operations with Active Directory
 */

import { withLdap, countEntries, getCachedList } from '../ldap';
import { buildUserFilter, buildUserSearchClause, parseUserEntry, userToLDAPAttributes, buildUserDN, escapeLDAPFilter, startOfMinute } from '../ldap/queries';
import { DirectoryError, WRITE_RESULT_UNKNOWN, directoryErrorCode } from '../ldap/errors';
import { toDirectoryError, domainRootDn, win32Code, UPN_IN_USE, isValidSamAccountName, isValidEmail, extractEntryData, replaceAttribute, changeGroupMember, compareAndSetAttribute, withAccountFlags, readBackWarning } from '../ldap/utils';
import { DefaultUserAccountControl, LDAPSearchBases, UserAttributes } from '../config';
import { unixMsToFileTime } from '../utils/ad-time';
import { isDnInUserScope, isSameDn } from '../utils/dn-scope';
import { generatePassword } from '../utils/password-generator';
import { parentDn, rdnValue, rdnValueEscaped } from '../utils/dn-helpers';
import type { ADUser, CreateUserInput, UpdateUserInput, ListUsersParams, PaginatedResponse } from '../types';
import { getMaxPwdAge } from './domain.service';
import { normaliseUsername } from './local-user.service';
import { compareBy, readSortedPage } from './sorted-list';
import { Attribute, Change } from 'ldapts';

/**
 * Sort keys the AD server can sort itself. Derived fields like
 * `enabled` (a userAccountControl bit) have no LDAP attribute to sort on, so
 * those lists are sorted here.
 */
const UserSortAttrs: Record<string, string> = {
  displayName: 'displayName',
  samAccountName: 'sAMAccountName',
  cn: 'cn',
  mail: 'mail',
  department: 'department',
  title: 'title',
  company: 'company',
  lastLogon: 'lastLogonTimestamp',
  whenCreated: 'whenCreated',
};

/** Somebody who opens "Locked" often has the locked-out person on the phone. Two people who ask in the same moment still share one search. */
const LOCKED_MAX_AGE_MS = 2_000;

/** The name that the lists show, see `toUserRow` in types/dto.ts. */
const shownName = (user: ADUser): string => user.displayName || user.cn || user.samAccountName;

/** What both lists of users pass to readSortedPage. */
function userOrder(sortBy: string, attributes: Record<string, string>, fields: Record<string, keyof ADUser>) {
  const field = fields[sortBy] ?? (sortBy as keyof ADUser);
  return {
    sortAttribute: attributes[sortBy],
    compare: compareBy<ADUser>(sortBy === 'displayName' ? shownName : (user) => user[field], shownName),
    placeEmpty: sortBy === 'displayName' ? shownName : undefined,
  };
}

/**
 * List users with pagination and filters
 */
export async function listUsers(params: ListUsersParams = {}): Promise<PaginatedResponse<ADUser>> {
  const { page, pageSize, sortBy = 'displayName', sortOrder = 'asc', filter, ou, enabled, department, title, company, search, status } = params;
  try {
    return await readSortedPage<ADUser>({
      key: `users|${status ?? ''}`,
      searchBase: ou || LDAPSearchBases.users,
      filter: buildUserFilter({ search: search || filter, enabled, status, department, title, company }),
      attributes: UserAttributes,
      parse: parseUserEntry,
      // AD cannot search for a lockout, see statusClause.
      ...(status && { keep: (user: ADUser) => user.accountState === status }),
      ...(status === 'locked' && { maxAgeMs: LOCKED_MAX_AGE_MS }),
      ...userOrder(sortBy, UserSortAttrs, { lastLogon: 'lastLogonTimestamp' }),
      sortOrder,
      page,
      pageSize,
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Count users matching a filter without loading entries (dashboard stats).
 * Cached alongside list results; invalidated by any directory write.
 */
export async function countUsers(params: { enabled?: boolean } = {}): Promise<number> {
  const searchBase = LDAPSearchBases.users;
  const searchFilter = buildUserFilter({ enabled: params.enabled });
  try {
    return await getCachedList(`count:users:${searchBase}:${searchFilter}`, () =>
      countEntries(searchBase, searchFilter),
    );
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * A user row enriched with computed password-expiry
 * fields. `passwordExpiresAt` is pwdLastSet + maxPwdAge; `daysUntilExpiry` is
 * the whole days until then, or since then as a negative number; 0 means less than a day either way.
 */
export type ExpiringPasswordUser = ADUser & {
  passwordExpiresAt?: Date;
  daysUntilExpiry?: number;
};

export interface ListExpiringPasswordsParams {
  days?: number;
  /** false: only passwords that still work. true: only expired ones. Left out: both. */
  expired?: boolean;
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

/**
 * Sort keys the AD server can sort itself for the expiring-passwords view. A
 * later pwdLastSet means a later expiry, so it stands for every time in the row.
 */
const ExpiringSortAttrs: Record<string, string> = {
  displayName: 'displayName',
  samAccountName: 'sAMAccountName',
  passwordLastSet: 'pwdLastSet',
  passwordExpires: 'pwdLastSet',
  daysUntilExpiry: 'pwdLastSet',
};

function enrichExpiry(user: ADUser, maxAgeMs: number, now: number): ExpiringPasswordUser {
  if (!user.pwdLastSet) {
    return { ...user };
  }
  const expiresAt = new Date(user.pwdLastSet.getTime() + maxAgeMs);
  return {
    ...user,
    passwordExpiresAt: expiresAt,
    // `|| 0` because Math.trunc gives -0 for less than a day ago.
    daysUntilExpiry: Math.trunc((expiresAt.getTime() - now) / 86_400_000) || 0,
  };
}

/**
 * List accounts whose passwords expire within `days`, filtered SERVER-SIDE.
 *
 * Instead of paging the entire directory and
 * filtering each page client-side, we build an LDAP range filter on pwdLastSet
 * so only the relevant accounts come back:
 *
 *   (&(objectCategory=person)(objectClass=user)
 *     (!(userAccountControl:1.2.840.113556.1.4.803:=2))      // not ACCOUNTDISABLE
 *     (!(userAccountControl:1.2.840.113556.1.4.803:=65536))  // not DONT_EXPIRE_PASSWORD
 *     (|(!(accountExpires=*))(accountExpires=0)(accountExpires>=<now>))  // account not expired
 *     (pwdLastSet>=1)                                         // exclude 0 = must-change
 *     (pwdLastSet<=<threshold>))                              // expires within window
 *
 * The bitwise exclusion uses the LDAP_MATCHING_RULE_BIT_AND OID
 * (1.2.840.113556.1.4.803), the same style as the enabled/ACCOUNTDISABLE
 * filter in buildUserFilter. The threshold is the FileTime of
 * (now - maxPwdAge + days): an account expires at pwdLastSet + maxPwdAge, so
 * "expires within N days" ⟺ pwdLastSet + maxPwdAge <= now + N days ⟺
 * pwdLastSet <= now - maxPwdAge + N days. Computed in BigInt because FileTime
 * exceeds 2^53.
 */
/**
 * When the domain policy disables expiry (maxPwdAge 0 / sentinel),
 * nothing can expire — returns an empty page rather than erroring.
 */
export async function listExpiringPasswords(
  params: ListExpiringPasswordsParams = {},
): Promise<PaginatedResponse<ExpiringPasswordUser>> {
  const { days = 30, expired, page = 1, pageSize = 20, sortBy = 'daysUntilExpiry', sortOrder = 'asc', search } = params;

  try {
    const { maxAgeMs, neverExpires } = await getMaxPwdAge();
    if (neverExpires) {
      // Domain passwords never expire — empty set.
      return { items: [], total: 0, page, pageSize, totalPages: 0 };
    }

    // A whole minute, so that the next page of the same list finds the same search in the cache.
    const now = startOfMinute();
    // threshold = filetime(now - maxPwdAge + days)
    const thresholdUnixMs = now - maxAgeMs + days * 86_400_000;
    const threshold = unixMsToFileTime(thresholdUnixMs).toString();

    const conditions: string[] = [
      '(objectCategory=person)',
      '(objectClass=user)',
      // exclude ACCOUNTDISABLE (0x2)
      '(!(userAccountControl:1.2.840.113556.1.4.803:=2))',
      // exclude DONT_EXPIRE_PASSWORD (0x10000 = 65536)
      '(!(userAccountControl:1.2.840.113556.1.4.803:=65536))',
      // exclude expired accounts; absent, 0 and the maximum value mean "never"
      `(|(!(accountExpires=*))(accountExpires=0)(accountExpires>=${unixMsToFileTime(now)}))`,
      // exclude pwdLastSet=0 (must-change-at-next-logon) — never "expiring"
      '(pwdLastSet>=1)',
      `(pwdLastSet<=${threshold})`,
    ];
    if (expired !== undefined) {
      const oldestValid = `(pwdLastSet>=${unixMsToFileTime(now - maxAgeMs)})`;
      conditions.push(expired ? `(!${oldestValid})` : oldestValid);
    }
    if (search) {
      const searchClause = buildUserSearchClause(search);
      if (searchClause) {
        conditions.push(searchClause);
      }
    }
    const list = await readSortedPage<ADUser>({
      key: 'expiring',
      searchBase: LDAPSearchBases.users,
      filter: `(&${conditions.join('')})`,
      attributes: UserAttributes,
      parse: parseUserEntry,
      ...userOrder(sortBy, ExpiringSortAttrs, { passwordLastSet: 'pwdLastSet', passwordExpires: 'pwdLastSet', daysUntilExpiry: 'pwdLastSet' }),
      sortOrder,
      page,
      pageSize,
    });
    return { ...list, items: list.items.map((user) => enrichExpiry(user, maxAgeMs, now)) };
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get user by DN
 */
export async function getUser(dn: string): Promise<ADUser> {
  // Refuse DNs outside the configured base / inside AD-internal
  // partitions (Configuration, Schema, System) before issuing the LDAP search.
  if (!isDnInUserScope(dn)) {
    throw new Error('User not in scope');
  }
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(dn, {
        scope: 'base',
        attributes: UserAttributes,
      });

      if (searchEntries.length === 0) {
        throw new Error('User not found');
      }

      return parseUserEntry(extractEntryData(searchEntries[0]));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get user by samAccountName
 */
export async function getUserBySamAccountName(samAccountName: string): Promise<ADUser> {
  try {
    return await withLdap(async (client) => {
      const searchBase = LDAPSearchBases.users;
      const escapedSamAccountName = escapeLDAPFilter(samAccountName);
      const searchFilter = `(&(objectClass=user)(!(objectClass=computer))(sAMAccountName=${escapedSamAccountName}))`;

      const { searchEntries } = await client.search(searchBase, {
        filter: searchFilter,
        scope: 'sub',
        attributes: UserAttributes,
      });

      if (searchEntries.length === 0) {
        throw new Error('User not found');
      }

      return parseUserEntry(extractEntryData(searchEntries[0]));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Create new user. `warnings` lists what failed after the account was created.
 */
export async function createUser(
  input: CreateUserInput,
  password: string | undefined = input.password,
): Promise<ADUser & { warnings?: string[] }> {
  // Validate input
  if (!isValidSamAccountName(input.samAccountName)) {
    throw new DirectoryError('Invalid samAccountName format');
  }

  if (input.mail && !isValidEmail(input.mail)) {
    throw new DirectoryError('Invalid email format');
  }

  if (!password && input.enabled !== false) {
    throw new DirectoryError('Set a password, or create the account disabled');
  }

  try {
    // Sign-in asks AD first, so an AD account with this name would shut out the local administrator.
    const { getLocalUser } = await import('../db/sqlite');
    if (getLocalUser(normaliseUsername(input.samAccountName))) {
      throw new DirectoryError('This logon name belongs to the local administrator of AD Manager. Choose another one');
    }

    const searchBase = LDAPSearchBases.users;
    const cn = input.displayName.trim();
    const dn = buildUserDN(cn, input.ou || searchBase);
    // The same check that every later request makes: a name that fails it would give an account nobody can open.
    if (!isDnInUserScope(dn)) {
      throw new DirectoryError('The display name cannot be used as the name of the account. Choose another one', { code: 'invalid' });
    }

    const attributes: Record<string, string | string[]> = {
      objectClass: ['top', 'person', 'organizationalPerson', 'user'],
      sAMAccountName: input.samAccountName,
      userAccountControl: DefaultUserAccountControl.toString(),
    };

    // AD rejects an add containing empty-string attribute values
    // (invalid attribute syntax), and the new-user form sends '' for every
    // field the admin left blank — include optional attributes only when set.
    for (const [name, value] of Object.entries(userToLDAPAttributes(input))) {
      if (value && value.length > 0) attributes[name] = value;
    }

    await withLdap(async (client) => {
      await client.add(dn, attributes);
    }).catch(async (error: unknown) => {
      throw (await explainTakenUpn(error, input.userPrincipalName)) ?? (await explainTakenName(error, input.samAccountName, dn)) ?? error;
    });

    const accountOptions = {
      enabled: input.enabled ?? true,
      passwordNeverExpires: input.passwordNeverExpires ?? false,
    };
    const mustChangePassword = input.mustChangePassword ?? !input.passwordNeverExpires;

    // The account is disabled until its password is accepted. When a step
    // fails, roll the half-created account back so "create" stays atomic.
    try {
      if (password) {
        await setUserPassword(dn, password, mustChangePassword);
      }
      await updateUser(dn, accountOptions);
    } catch (setupError) {
      const message = toDirectoryError(setupError).message;
      // The rollback below decides what is left, so do not send anyone to check the account.
      const reason = message === WRITE_RESULT_UNKNOWN ? 'The directory did not answer in time' : message;
      try {
        await deleteUser(dn);
      } catch (rollbackError) {
        console.error(`[LDAP] Rollback of half-created user ${dn} failed:`, rollbackError);
        throw new DirectoryError(
          `${reason}. The unfinished account ${input.samAccountName} could not be removed. Delete it before you try again.`,
          { cause: setupError },
        );
      }
      throw new DirectoryError(`${reason}. The user was not created.`, { cause: setupError, code: 'refused' });
    }

    const warnings: string[] = [];
    const memberOf: string[] = [];
    for (const groupDn of input.memberOf ?? []) {
      try {
        await addUserToGroup(dn, groupDn);
        memberOf.push(groupDn);
      } catch (error) {
        warnings.push(`Add to group ${rdnValue(groupDn) || groupDn}: ${toDirectoryError(error).message}`);
      }
    }

    const user = await getUser(dn).catch((error: unknown) => {
      warnings.push(readBackWarning(error));
      // The account exists, so answer with the values that were just written.
      return parseUserEntry({
        dn,
        cn,
        ...attributes,
        userAccountControl: withAccountFlags(String(DefaultUserAccountControl), accountOptions),
        pwdLastSet: password && !mustChangePassword ? undefined : '0',
        memberOf,
      });
    });
    return warnings.length > 0 ? { ...user, warnings } : user;
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Say which name is taken when an object could not be added or moved. AD gives
 * the same answer for a logon name anywhere in the domain and for an object
 * name in one container. Null when the error is another one.
 */
async function explainTakenName(error: unknown, samAccountName: string | null, dn: string): Promise<DirectoryError | null> {
  if (directoryErrorCode(error) !== 'name_taken') return null;
  const nameUsed = samAccountName !== null && await withLdap(async (client) => {
    const { searchEntries } = await client.search(domainRootDn(), {
      scope: 'sub',
      filter: `(sAMAccountName=${escapeLDAPFilter(samAccountName)})`,
      attributes: ['1.1'],
    });
    return searchEntries.length > 0;
  }, { idempotent: true }).catch(() => false);
  const message = nameUsed
    ? `The logon name ${samAccountName} is already in use. Choose another one`
    : `${rdnValue(parentDn(dn))} already contains an object called "${rdnValue(dn)}". Change the ${samAccountName === null ? 'name' : 'display name'} or choose another place`;
  const field = nameUsed ? 'samAccountName' : samAccountName === null ? undefined : 'displayName';
  return new DirectoryError(message, { cause: error, code: 'name_taken', field });
}

/**
 * Say that a user principal name is in use when that is why a write was refused.
 * AD has a code of its own for it; another server only names a constraint, so
 * the account that has the name is searched for. Null when it is another reason.
 */
async function explainTakenUpn(error: unknown, upn: string | undefined, ownDn?: string): Promise<DirectoryError | null> {
  if (!upn || (error as { name?: unknown } | null)?.name !== 'ConstraintViolationError') return null;
  const isTaken = win32Code(error) === UPN_IN_USE || await withLdap(async (client) => {
    const { searchEntries } = await client.search(domainRootDn(), {
      scope: 'sub',
      filter: `(userPrincipalName=${escapeLDAPFilter(upn)})`,
      attributes: ['1.1'],
    });
    return searchEntries.some((entry) => !ownDn || !isSameDn(entry.dn, ownDn));
  }, { idempotent: true }).catch(() => false);
  return isTaken
    ? new DirectoryError('This user principal name is already in use. Choose another one', { cause: error, code: 'name_taken', field: 'userPrincipalName' })
    : null;
}

/**
 * Update user. Absent fields stay as they are; an empty string clears the attribute.
 */
export async function updateUser(dn: string, input: UpdateUserInput): Promise<void> {
  if (!isDnInUserScope(dn)) {
    throw new DirectoryError('User not in scope');
  }
  try {
    const changes = Object.entries(userToLDAPAttributes(input)).map(([type, value]) =>
      replaceAttribute(type, value)
    );

    if (input.accountExpiresAt !== undefined) {
      const expires = input.accountExpiresAt ? unixMsToFileTime(Date.parse(input.accountExpiresAt)) : 0;
      changes.push(replaceAttribute('accountExpires', String(expires)));
    }

    // Every write of pwdLastSet restarts password expiry, so skip it when nothing changes.
    if (
      input.mustChangePassword !== undefined &&
      input.mustChangePassword !== (await getUser(dn)).mustChangePassword
    ) {
      changes.push(replaceAttribute('pwdLastSet', input.mustChangePassword ? '0' : '-1'));
    }

    if (input.enabled !== undefined || input.passwordNeverExpires !== undefined) {
      await withLdap((client, signal) =>
        compareAndSetAttribute(client, dn, 'userAccountControl', (uac) => withAccountFlags(uac, input), changes, signal)
      );
    } else if (changes.length > 0) {
      await withLdap(async (client) => {
        await client.modify(dn, changes);
      });
    }
  } catch (error) {
    throw (await explainTakenUpn(error, input.userPrincipalName, dn)) ?? toDirectoryError(error);
  }
}

/**
 * Delete user
 */
export async function deleteUser(dn: string): Promise<void> {
  try {
    await withLdap(async (client) => {
      await client.del(dn);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Enable user account
 */
export async function enableUser(dn: string): Promise<void> {
  await updateUser(dn, { enabled: true });
}

/**
 * Disable user account
 */
export async function disableUser(dn: string): Promise<void> {
  await updateUser(dn, { enabled: false });
}

/**
 * Unlock an account that too many wrong passwords have locked
 */
export async function unlockUser(dn: string): Promise<void> {
  try {
    await withLdap(async (client) => {
      await client.modify(dn, [replaceAttribute('lockoutTime', '0')]);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Set user password
 */
export async function setUserPassword(dn: string, newPassword: string, forceChangeOnNextLogin: boolean = false): Promise<void> {
  try {
    const passwordBuffer = Buffer.from(`"${newPassword}"`, 'utf16le');

    await withLdap(async (client) => {
      const changes: Change[] = [
        new Change({
          operation: 'replace',
          modification: new Attribute({
            type: 'unicodePwd',
            values: [passwordBuffer]
          })
        })
      ];

      if (forceChangeOnNextLogin) {
        changes.push(
          new Change({
            operation: 'replace',
            modification: new Attribute({
              type: 'pwdLastSet',
              values: ['0']
            })
          })
        );
      }

      await client.modify(dn, changes);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Reset user password
 */
export async function resetUserPassword(dn: string, forceChangeOnNextLogin = true): Promise<string> {
  const { PasswordPolicy } = await import('../config/password-policy.config');
  const newPassword = generatePassword(Math.min(PasswordPolicy.maxLength, Math.max(16, PasswordPolicy.minLength)));

  // One modify for both: a second step that fails would lose the password already set.
  await setUserPassword(dn, newPassword, forceChangeOnNextLogin);

  return newPassword;
}

/**
 * Add user to group
 */
export async function addUserToGroup(userDn: string, groupDn: string): Promise<void> {
  try {
    await withLdap((client) => changeGroupMember(client, 'add', groupDn, userDn));
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Remove user from group
 */
export async function removeUserFromGroup(userDn: string, groupDn: string): Promise<void> {
  try {
    await withLdap((client) => changeGroupMember(client, 'delete', groupDn, userDn));
  } catch (error) {
    throw toDirectoryError(error);
  }
}

export interface CloneGroupsResult {
  added: string[];
  skipped: string[];
  failed: { dn: string; error: string }[];
}

/**
 * Clone group memberships from one user to another.
 * Copies all groups from sourceUserDn to targetUserDn that the target doesn't already belong to.
 */
export async function cloneGroupMembership(
  sourceUserDn: string,
  targetUserDn: string
): Promise<CloneGroupsResult> {
  const sourceUser = await getUser(sourceUserDn);
  const targetUser = await getUser(targetUserDn);

  const sourceGroups = sourceUser.memberOf || [];
  const targetGroups = new Set(targetUser.memberOf || []);

  const result: CloneGroupsResult = {
    added: [],
    skipped: [],
    failed: [],
  };

  for (const groupDn of sourceGroups) {
    if (targetGroups.has(groupDn)) {
      result.skipped.push(groupDn);
      continue;
    }

    try {
      await addUserToGroup(targetUserDn, groupDn);
      result.added.push(groupDn);
    } catch (error) {
      result.failed.push({
        dn: groupDn,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  return result;
}

/**
 * Move user to a different OU. Returns the new DN.
 */
export async function moveUser(dn: string, newParentDn: string): Promise<string> {
  // Refuse to move into / out of AD-internal partitions
  // and validate scope BEFORE composing the new DN.
  if (!isDnInUserScope(dn)) {
    throw new Error('User not in scope');
  }
  if (!isDnInUserScope(newParentDn)) {
    throw new Error('Target parent DN not in scope');
  }
  try {
    // The leading RDN value stays in its RFC 4514 escaped form, so a name such
    // as `CN=Smith\,John` survives the move. A DN in scope always has one.
    const newDn = `CN=${rdnValueEscaped(dn)},${newParentDn}`;
    await withLdap(async (client) => {
      await client.modifyDN(dn, newDn);
    }).catch(async (error: unknown) => {
      throw (await explainTakenName(error, null, newDn)) ?? error;
    });
    return newDn;
  } catch (error) {
    throw toDirectoryError(error);
  }
}
