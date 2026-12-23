import type { ADUser, CreateUserInput, UpdateUserInput } from '../types/user';
import type { ADGroup, CreateGroupInput, UpdateGroupInput } from '../types/group';
import { userState, type AccountState } from '../utils/account-status';
import { parseAdTime, unixMsToFileTime } from '../utils/ad-time';

/**
 * Escape LDAP filter string according to RFC 4515
 * Escapes characters ( ) \ * / NUL
 */
export function escapeLDAPFilter(input: string): string {
  if (!input) return '';
  // RFC 4515:
  // \ -> \5c
  // * -> \2a
  // ( -> \28
  // ) -> \29
  // NUL -> \00
  return input
    .replace(/\\/g, '\\5c')
    .replace(/\*/g, '\\2a')
    .replace(/\(/g, '\\28')
    .replace(/\)/g, '\\29')
    .replace(/\u0000/g, '\\00');
}

/**
 * Build LDAP search clause matching user attributes for a free-text search string.
 * Supports tokenization for multi-word queries (e.g., "John Doe") matching across
 * sAMAccountName, cn, displayName, givenName, sn, mail, userPrincipalName,
 * telephoneNumber, mobile, description, title, department, company.
 */
export function buildUserSearchClause(searchTerm: string): string {
  const trimmed = searchTerm.trim();
  if (!trimmed) return '';
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  const tokenToClause = (t: string) => {
    const escaped = escapeLDAPFilter(t);
    return `(|(sAMAccountName=*${escaped}*)(cn=*${escaped}*)(displayName=*${escaped}*)(givenName=*${escaped}*)(sn=*${escaped}*)(mail=*${escaped}*)(userPrincipalName=*${escaped}*)(telephoneNumber=*${escaped}*)(mobile=*${escaped}*)(description=*${escaped}*)(title=*${escaped}*)(department=*${escaped}*)(company=*${escaped}*))`;
  };

  if (tokens.length === 1) {
    return tokenToClause(tokens[0]);
  }

  const escapedFull = escapeLDAPFilter(trimmed);
  const tokenClauses = tokens.map(tokenToClause);
  return `(|(&${tokenClauses.join('')})(|(displayName=*${escapedFull}*)(cn=*${escapedFull}*)(description=*${escapedFull}*)))`;
}

/**
 * Build user search filter
 */
export function buildUserFilter(filters: {
  search?: string;
  enabled?: boolean;
  department?: string;
  title?: string;
  company?: string;
  status?: AccountState;
}): string {
  const conditions: string[] = ['(objectClass=user)', '(!(objectClass=computer))'];

  if (filters.search) {
    const searchClause = buildUserSearchClause(filters.search);
    if (searchClause) {
      conditions.push(searchClause);
    }
  }

  if (filters.department) {
    conditions.push(`(department=${escapeLDAPFilter(filters.department)})`);
  }

  if (filters.title) {
    conditions.push(`(title=${escapeLDAPFilter(filters.title)})`);
  }

  if (filters.company) {
    conditions.push(`(company=${escapeLDAPFilter(filters.company)})`);
  }

  if (filters.enabled !== undefined) {
    if (filters.enabled) {
      conditions.push('(!(userAccountControl:1.2.840.113556.1.4.803:=2))');
    } else {
      conditions.push('(userAccountControl:1.2.840.113556.1.4.803:=2)');
    }
  }

  if (filters.status) conditions.push(statusClause(filters.status));

  return `(&${conditions.join('')})`;
}

/**
 * The part of an account state that AD can search for. AD computes the lockout
 * only for entries it returns, so a list for "locked" or "active" must still
 * compare `accountState` of each entry.
 */
function statusClause(status: AccountState): string {
  const disabled = '(userAccountControl:1.2.840.113556.1.4.803:=2)';
  if (status === 'disabled') return disabled;
  // A whole minute, so that the next page of the same list has the same filter.
  const now = unixMsToFileTime(startOfMinute());
  // Absent, 0 and the maximum value mean "never".
  const expired = `(&(accountExpires>=1)(accountExpires<=${now}))`;
  if (status === 'expired') return `(!${disabled})${expired}`;
  return `(!${disabled})(!${expired})${status === 'locked' ? '(lockoutTime>=1)' : ''}`;
}

export function startOfMinute(): number {
  return Math.floor(Date.now() / 60_000) * 60_000;
}

/**
 * Build LDAP search clause matching group attributes for a free-text search string.
 */
export function buildGroupSearchClause(searchTerm: string): string {
  const trimmed = searchTerm.trim();
  if (!trimmed) return '';
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  const tokenToClause = (t: string) => {
    const escaped = escapeLDAPFilter(t);
    return `(|(sAMAccountName=*${escaped}*)(cn=*${escaped}*)(displayName=*${escaped}*)(mail=*${escaped}*)(description=*${escaped}*))`;
  };

  if (tokens.length === 1) {
    return tokenToClause(tokens[0]);
  }

  const escapedFull = escapeLDAPFilter(trimmed);
  const tokenClauses = tokens.map(tokenToClause);
  return `(|(&${tokenClauses.join('')})(|(displayName=*${escapedFull}*)(cn=*${escapedFull}*)(description=*${escapedFull}*)))`;
}

export type GroupScopeName = 'global' | 'domain_local' | 'universal';

/**
 * Build group search filter
 */
export function buildGroupFilter(filters: {
  search?: string;
  groupType?: 'security' | 'distribution';
  groupScope?: GroupScopeName;
}): string {
  const conditions: string[] = ['(objectClass=group)'];

  if (filters.search) {
    const searchClause = buildGroupSearchClause(filters.search);
    if (searchClause) {
      conditions.push(searchClause);
    }
  }

  if (filters.groupType === 'security') {
    conditions.push('(groupType:1.2.840.113556.1.4.803:=2147483648)');
  } else if (filters.groupType === 'distribution') {
    conditions.push('(!(groupType:1.2.840.113556.1.4.803:=2147483648))');
  }

  if (filters.groupScope === 'global') {
    conditions.push('(groupType:1.2.840.113556.1.4.803:=2)');
  } else if (filters.groupScope === 'domain_local') {
    conditions.push('(groupType:1.2.840.113556.1.4.803:=4)');
  } else if (filters.groupScope === 'universal') {
    conditions.push('(groupType:1.2.840.113556.1.4.803:=8)');
  }

  return `(&${conditions.join('')})`;
}

/**
 * Escape DN value according to RFC 4514
 * Escapes characters , + " \ < > ; = NUL and leading/trailing spaces or leading #
 */
export function escapeDNValue(input: string): string {
  if (!input) return '';
  let escaped = input
    .replace(/\\/g, '\\\\')
    .replace(/,/g, '\\,')
    .replace(/\+/g, '\\+')
    .replace(/"/g, '\\"')
    .replace(/</g, '\\<')
    .replace(/>/g, '\\>')
    .replace(/;/g, '\\;')
    .replace(/=/g, '\\=')
    .replace(/\u0000/g, '\\00');

  // Escape leading space or #
  if (escaped.startsWith(' ')) {
    escaped = '\\ ' + escaped.substring(1);
  } else if (escaped.startsWith('#')) {
    escaped = '\\#' + escaped.substring(1);
  }

  // Escape trailing space
  if (escaped.endsWith(' ') && escaped.length > 1 && !escaped.endsWith('\\ ')) {
    escaped = escaped.substring(0, escaped.length - 1) + '\\ ';
  }

  return escaped;
}

/** The domain root is a search base, not a place for accounts. Like ADUC, use the Users container there. */
function creationContainer(baseDN: string): string {
  return /^\s*DC=/i.test(baseDN) ? `CN=Users,${baseDN}` : baseDN;
}

/**
 * Build the DN of a new user from the name of the object, as ADUC shows it
 */
export function buildUserDN(cn: string, baseDN: string): string {
  return `CN=${escapeDNValue(cn)},${creationContainer(baseDN)}`;
}

/**
 * Build group DN from samAccountName
 */
export function buildGroupDN(samAccountName: string, baseDN: string): string {
  return `CN=${escapeDNValue(samAccountName)},${creationContainer(baseDN)}`;
}

/**
 * Convert Windows FileTime (100-nanosecond intervals since 1601-01-01) to JS Date
 * Formula: (FileTime / 10000) - 11644473600000 = ms since 1970
 */
function parseFileTime(fileTime: string | number | unknown): Date | null {
  if (!fileTime || fileTime === '0' || fileTime === 0) return null;
  const ft = typeof fileTime === 'string' ? parseInt(fileTime, 10) : typeof fileTime === 'number' ? fileTime : NaN;

  // Handle potential overflow or invalid numbers
  if (isNaN(ft)) return null;

  // The magic number is the difference in milliseconds between 1601 and 1970
  const EPOCH_DIFF = 11644473600000;

  try {
    const ms = (ft / 10000) - EPOCH_DIFF;
    // Basic validation: if year is < 1970 or > 3000, treat as invalid
    const date = new Date(ms);
    if (date.getFullYear() < 1970 || date.getFullYear() > 3000) return null;
    return date;
  } catch {
    return null;
  }
}

/**
 * Ensure value is a string
 */
function ensureString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  if (Array.isArray(value)) return value[0]?.toString?.() || '';
  return String(value);
}

const ACCOUNT_DISABLED = 0x2;
const ACCOUNT_LOCKED = 0x10;

/**
 * The state of an account from its userAccountControl, accountExpires,
 * lockoutTime and msDS-User-Account-Control-Computed. `lockoutTime` stays set
 * after a lockout has ended; only the computed flag tells whether it still holds.
 * `lockedAt` is undefined when the service account may not read that flag.
 */
export function parseAccountState(entry: Record<string, unknown>) {
  const enabled = (Number(ensureString(entry.userAccountControl)) & ACCOUNT_DISABLED) === 0;
  const accountExpires = parseFileTime(entry.accountExpires);
  const computed = ensureString(entry['msDS-User-Account-Control-Computed']);
  const lockedAt = computed === ''
    ? undefined
    : Number(computed) & ACCOUNT_LOCKED ? parseFileTime(entry.lockoutTime) ?? new Date() : null;
  return { enabled, accountExpires, lockedAt, accountState: userState({ enabled, accountExpires, lockedAt }) };
}

/**
 * Parse LDAP entry to user object
 */
export function parseUserEntry(entry: Record<string, unknown>): ADUser {
  const uac = parseInt(ensureString(entry.userAccountControl) || '0', 10);
  return {
    ...parseAccountState(entry),
    dn: ensureString(entry.dn),
    cn: ensureString(entry.cn),
    samAccountName: ensureString(entry.sAMAccountName),
    userPrincipalName: ensureString(entry.userPrincipalName),
    objectClass: Array.isArray(entry.objectClass) ? entry.objectClass.map(String) : [],
    givenName: ensureString(entry.givenName),
    sn: ensureString(entry.sn),
    displayName: ensureString(entry.displayName),
    description: ensureString(entry.description),
    mail: ensureString(entry.mail),
    proxyAddresses: Array.isArray(entry.proxyAddresses)
      ? entry.proxyAddresses.map(String)
      : entry.proxyAddresses
        ? [String(entry.proxyAddresses)]
        : [],
    telephoneNumber: ensureString(entry.telephoneNumber),
    mobile: ensureString(entry.mobile),
    userAccountControl: uac,
    passwordNeverExpires: (uac & 0x10000) !== 0,
    mustChangePassword:
      parseFileTime(entry.pwdLastSet)?.getTime() === new Date(0).getTime() ||
      ensureString(entry.pwdLastSet) === '0',
    pwdLastSet: parseFileTime(entry.pwdLastSet),
    lastLogon: parseFileTime(entry.lastLogon),
    lastLogonTimestamp: parseFileTime(entry.lastLogonTimestamp),
    department: ensureString(entry.department),
    title: ensureString(entry.title),
    company: ensureString(entry.company),
    manager: ensureString(entry.manager),
    physicalDeliveryOfficeName: ensureString(entry.physicalDeliveryOfficeName),
    streetAddress: ensureString(entry.streetAddress),
    l: ensureString(entry.l),
    st: ensureString(entry.st),
    postalCode: ensureString(entry.postalCode),
    co: ensureString(entry.co),
    memberOf: Array.isArray(entry.memberOf)
      ? entry.memberOf.map(String)
      : entry.memberOf
        ? [String(entry.memberOf)]
        : [],
    whenCreated: parseAdTime(entry.whenCreated) ?? new Date(),
    whenChanged: parseAdTime(entry.whenChanged) ?? new Date(),
    objectGUID: Buffer.isBuffer(entry.objectGUID) ? entry.objectGUID : Buffer.alloc(0),
    objectSid: Buffer.isBuffer(entry.objectSid) ? entry.objectSid : Buffer.alloc(0),
  };
}

/**
 * True for Domain Users, Guests, Computers, Controllers and Read-only Domain
 * Controllers (513 to 516, 521), in every language. The RID is the last four
 * bytes of the SID. For these RIDs they are ASCII, so they are intact even
 * where the SID was decoded as text.
 */
const hasPrimaryMembers = (sid: unknown): boolean => /[\x01-\x04\x09]\x02\0\0$/.test(Buffer.isBuffer(sid) ? sid.toString('latin1') : String(sid ?? ''));

/**
 * Parse LDAP entry to group object
 */
export function parseGroupEntry(entry: Record<string, unknown>): ADGroup {
  // Helper to safely get string value from LDAP attribute (may be array or string)
  const getString = (val: unknown): string => {
    if (Array.isArray(val)) return String(val[0] || '');
    return String(val || '');
  };

  // AD returns more than 1500 members under a key like `member;range=0-1499`.
  // shortcut: lists show only that first part, read all of it with getGroup.
  const firstPart = entry.member === undefined
    ? Object.entries(entry).find(([key]) => /^member;range=/i.test(key))
    : undefined;
  const member = firstPart ? firstPart[1] : entry.member;
  const members = Array.isArray(member) ? member.map(String) : member ? [String(member)] : [];

  return {
    dn: getString(entry.dn),
    cn: getString(entry.cn),
    samAccountName: getString(entry.sAMAccountName),
    objectClass: Array.isArray(entry.objectClass)
      ? entry.objectClass.map(String)
      : entry.objectClass
        ? [String(entry.objectClass)]
        : [],
    groupType: parseInt(getString(entry.groupType) || '0', 10),
    groupScope: parseInt(getString(entry.groupType) || '0', 10),
    description: getString(entry.description),
    mail: getString(entry.mail),
    managedBy: getString(entry.managedBy),
    member: members,
    memberCount: members.length,
    ...(firstPart && !firstPart[0].endsWith('*') ? { memberIsPartial: true } : {}),
    ...(hasPrimaryMembers(entry.objectSid) ? { hasPrimaryMembers: true } : {}),
    memberOf: Array.isArray(entry.memberOf)
      ? entry.memberOf.map(String)
      : entry.memberOf
        ? [String(entry.memberOf)]
        : [],
    whenCreated: parseAdTime(entry.whenCreated) ?? new Date(),
    whenChanged: parseAdTime(entry.whenChanged) ?? new Date(),
    objectGUID: Buffer.isBuffer(entry.objectGUID) ? entry.objectGUID : Buffer.alloc(0),
    objectSid: Buffer.isBuffer(entry.objectSid) ? entry.objectSid : Buffer.alloc(0),
  };
}

/** User fields that map one to one to an LDAP attribute of the same name. */
const WRITABLE_USER_ATTRIBUTES = [
  'givenName', 'userPrincipalName', 'sn', 'displayName', 'description', 'mail', 'proxyAddresses',
  'telephoneNumber', 'mobile', 'department', 'title', 'company', 'manager',
  'physicalDeliveryOfficeName', 'streetAddress', 'l', 'st', 'postalCode', 'co',
] as const;

/**
 * Convert user object to LDAP attributes. An empty value is kept, because on
 * update it means "clear this attribute"; only absent fields are left out.
 */
export function userToLDAPAttributes(
  user: Partial<ADUser | CreateUserInput | UpdateUserInput>
): Record<string, string | string[]> {
  const attributes: Record<string, string | string[]> = {};
  const u = user as UpdateUserInput;

  for (const name of WRITABLE_USER_ATTRIBUTES) {
    const value = u[name];
    if (value !== undefined) attributes[name] = value;
  }

  return attributes;
}

/**
 * Convert group object to LDAP attributes
 */
export function groupToLDAPAttributes(
  group: Partial<ADGroup | CreateGroupInput | UpdateGroupInput> | Record<string, unknown>
): Record<string, unknown> {
  const attributes: Record<string, unknown> = {};

  const g = group as Partial<ADGroup & CreateGroupInput & UpdateGroupInput>;
  if (g.description !== undefined) attributes.description = g.description;
  if (g.managedBy !== undefined) attributes.managedBy = g.managedBy;

  return attributes;
}

