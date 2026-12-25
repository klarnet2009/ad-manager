/**
 * What the pages get from the API: dates are ISO text or null, texts are never
 * undefined, and one object has the same shape in a list and on its own.
 * `docs/api.md` describes the answers themselves.
 */

import { isSameDn } from '@/lib/utils/dn-scope';
import { userState, type AccountState } from '@/lib/utils/account-status';
import { toAdTimeIso } from '@/lib/utils/ad-time';

export type { AccountState };

export type Raw = Record<string, unknown>;

export interface ListPage<Row> {
  items: Row[];
  /** A lower bound while `totalIsEstimate` is set. */
  total: number;
  page: number;
  totalPages: number;
  totalIsEstimate?: boolean;
  /** The server stops at its own maximum, so the directory holds more than `total`. */
  limited?: boolean;
  /**
   * Marks for the rows before this page and for those up to its end. When `before`
   * is not the `after` of the previous page, the list has changed between the two
   * requests and rows can be missing: read it again from page 1. The audit log has
   * no marks: it grows at the top, so a row can only come twice.
   */
  order?: { before: string; after: string };
}

/** How often a list that changes while it is read is read again, each time a second later than the last. */
export const MAX_REREADS = 3;

export interface SortParams {
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface UserListParams extends SortParams {
  search?: string;
  /** The state as `accountState` shows it. */
  status?: AccountState;
  /** Every account that is not disabled, also an expired or locked one. */
  enabled?: boolean;
  /** With everything below it. */
  ou?: string;
  department?: string;
  title?: string;
  company?: string;
}

export interface GroupListParams extends SortParams {
  search?: string;
  groupType?: 'security' | 'distribution';
  groupScope?: 'global' | 'domain_local' | 'universal';
  /** With everything below it. */
  ou?: string;
}

export interface ComputerListParams extends SortParams {
  search?: string;
  enabled?: boolean;
  operatingSystem?: string;
  kind?: ComputerRow['kind'];
  /** With everything below it. */
  ou?: string;
}

export interface PasswordListParams extends SortParams {
  search?: string;
  days?: number;
  /** false: only passwords that still work. true: only expired ones. */
  expired?: boolean;
}

export interface UserRow {
  /** The DN: key for selection and bulk actions. */
  id: string;
  dn: string;
  /** What to call the person: display name, else common name, else logon name. */
  name: string;
  samAccountName: string;
  userPrincipalName: string;
  displayName: string;
  givenName: string;
  sn: string;
  description: string;
  mail: string;
  proxyAddresses: string[];
  telephoneNumber: string;
  mobile: string;
  title: string;
  department: string;
  company: string;
  /** DN */
  manager: string;
  physicalDeliveryOfficeName: string;
  streetAddress: string;
  l: string;
  st: string;
  postalCode: string;
  co: string;
  memberOf: string[];
  enabled: boolean;
  accountState: AccountState;
  /** Set only while the account is locked, also when it is disabled or expired. undefined: AD does not let us know. */
  lockedAt?: string | null;
  passwordNeverExpires: boolean;
  mustChangePassword: boolean;
  userAccountControl: number;
  /** The later of the two values AD keeps. null when AD knows of no sign-in. */
  lastLogon: string | null;
  pwdLastSet: string | null;
  /** null means that the account does not expire. */
  accountExpires: string | null;
  whenCreated: string | null;
  whenChanged: string | null;
}

export interface PasswordRow extends UserRow {
  passwordExpiresAt: string | null;
  daysUntilExpiry: number | null;
}

export interface GroupRow {
  id: string;
  dn: string;
  name: string;
  cn: string;
  samAccountName: string;
  description: string;
  mail: string;
  groupType: 'Security' | 'Distribution';
  groupScope: 'Global' | 'DomainLocal' | 'Universal';
  /** DN */
  managedBy: string;
  memberCount: number;
  /** `members` holds only the first part and `memberCount` is a lower bound. Never set on a single group. */
  membersArePartial: boolean;
  /** Domain Users and the like: accounts belong to it through their primary group, which AD does not list. `memberCount` is then not the number of members. */
  hasPrimaryMembers: boolean;
  members: string[];
  memberOf: string[];
  whenCreated: string | null;
  whenChanged: string | null;
}

export interface ComputerRow {
  id: string;
  dn: string;
  name: string;
  samAccountName: string;
  dnsHostName: string;
  operatingSystem: string;
  operatingSystemVersion: string;
  kind: 'dc' | 'server' | 'workstation';
  description: string;
  location: string;
  /** DN */
  managedBy: string;
  memberOf: string[];
  enabled: boolean;
  lastLogon: string | null;
  whenCreated: string | null;
  whenChanged: string | null;
}

export interface OuRow {
  id: string;
  dn: string;
  name: string;
  description: string;
  /** DN */
  managedBy: string;
  /** Policies linked above this OU do not apply here, except enforced ones. */
  blocksInheritance: boolean;
  /** Only the links on this OU itself. Order 1 has the highest precedence. */
  linkedPolicies: { gpoId: string; gpoName: string; enabled: boolean; enforced: boolean; order: number }[];
  whenCreated: string | null;
  whenChanged: string | null;
}

export interface OuContents {
  users: {
    id: string;
    displayName: string;
    samAccountName: string;
    enabled: boolean;
    accountState: AccountState;
    lockedAt?: string | null;
  }[];
  groups: { id: string; name: string; groupType: 'Security' | 'Distribution' }[];
  computers: { id: string; name: string; enabled: boolean }[];
  ous: { id: string; name: string; dn: string }[];
  counts: { users: number; groups: number; computers: number; ous: number };
}

export type GpoStatus = 'All Enabled' | 'User Disabled' | 'Computer Disabled' | 'All Disabled';

/** The value the API takes for each status when a policy is changed. */
export const GPO_STATUS_FLAGS: Record<GpoStatus, number> = {
  'All Enabled': 0,
  'User Disabled': 1,
  'Computer Disabled': 2,
  'All Disabled': 3,
};

export interface GpoLink {
  targetDN: string;
  targetName: string;
  targetType: 'domain' | 'ou' | 'unknown';
  enabled: boolean;
  enforced: boolean;
  /** 1 has the highest precedence. */
  order: number;
}

export interface GpoRow {
  id: string;
  name: string;
  distinguishedName: string;
  description: string;
  status: GpoStatus;
  version: number;
  created: string | null;
  modified: string | null;
  domain: string;
  /** null when the links could not be read: unknown, not "none". */
  gpoLinks: GpoLink[] | null;
}

export interface GpoDetail extends GpoRow {
  sysvolPath: string;
  machineSettings: string[];
  userSettings: string[];
  settingsCategories: string[];
}

export interface OuPolicies {
  targetDN: string;
  targetName: string;
  targetType: GpoLink['targetType'];
  links: { gpoId: string; gpoName: string; enabled: boolean; enforced: boolean; order: number }[];
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  action: string;
  objectType: 'user' | 'group' | 'computer' | 'ou' | 'gpo' | 'system' | 'bulk';
  objectDn?: string;
  objectName: string;
  performedBy: string;
  performedByDn?: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  details?: string;
  changes?: Record<string, { old: unknown; new: unknown }>;
  /** Why, as the person typed it. */
  reason?: string;
  /** Of a membership change. */
  group?: { dn: string; name: string };
  member?: { dn: string; name: string };
  /** Of a move. */
  newDn?: string;
  /** Where the object is now. Not set while that is `objectDn`; null when it was deleted since. */
  currentDn?: string | null;
  /** Of a policy link: the OU or domain. */
  linkedTo?: { dn: string; name: string };
  /** Of a copy of group memberships. */
  copiedFrom?: { dn: string; name: string };
  success: boolean;
  errorMessage?: string;
  ipAddress?: string;
  userAgent?: string;
}

/** A person, group or computer for a DN that another object refers to. */
export interface NamedObject {
  dn: string;
  name: string;
  samAccountName: string;
  mail: string;
  /** unknown: in the directory, but none of the three, such as a contact or an account of another domain. */
  kind: 'user' | 'group' | 'computer' | 'unknown';
}

export interface DashboardStats {
  domain: string | null;
  directoryReachable: boolean;
  totalUsers: number;
  enabledUsers: number;
  disabledUsers: number;
  totalGroups: number;
  securityGroups: number;
  distributionGroups: number;
  /** null when they could not be counted. */
  totalComputers: number | null;
  organizationalUnits: number | null;
  recentActivity: {
    id: string;
    timestamp: string;
    user: string;
    action: string;
    resource: string;
    severity: AuditEvent['severity'];
    success: boolean;
  }[];
  securityAlerts: { id: string; timestamp: string; action: string; target: string; details: string; ipAddress: string }[];
  /** null for a role without access to the audit log. */
  securityAlertCount: number | null;
}

const text = (value: unknown): string => (value == null ? '' : String(value));
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value ? [String(value)] : []);
const iso = (value: unknown): string | null => toAdTimeIso(value) || null;
const later = (a: string | null, b: string | null) => (a && b ? (a > b ? a : b) : a ?? b);

const ACCOUNT_DISABLED = 0x0002;
const DOMAIN_CONTROLLER = 0x2000 | 0x4000000; // SERVER_TRUST_ACCOUNT, PARTIAL_SECRETS_ACCOUNT

export function toUserRow(raw: Raw): UserRow {
  const userAccountControl = Number(raw.userAccountControl) || 0;
  const row = {
    id: text(raw.dn),
    dn: text(raw.dn),
    name: text(raw.displayName) || text(raw.cn) || text(raw.samAccountName),
    samAccountName: text(raw.samAccountName),
    userPrincipalName: text(raw.userPrincipalName),
    displayName: text(raw.displayName),
    givenName: text(raw.givenName),
    sn: text(raw.sn),
    description: text(raw.description),
    mail: text(raw.mail),
    proxyAddresses: list(raw.proxyAddresses),
    telephoneNumber: text(raw.telephoneNumber),
    mobile: text(raw.mobile),
    title: text(raw.title),
    department: text(raw.department),
    company: text(raw.company),
    manager: text(raw.manager),
    physicalDeliveryOfficeName: text(raw.physicalDeliveryOfficeName),
    streetAddress: text(raw.streetAddress),
    l: text(raw.l),
    st: text(raw.st),
    postalCode: text(raw.postalCode),
    co: text(raw.co),
    memberOf: list(raw.memberOf),
    enabled: (userAccountControl & ACCOUNT_DISABLED) === 0,
    lockedAt: raw.lockedAt === undefined ? undefined : iso(raw.lockedAt),
    passwordNeverExpires: raw.passwordNeverExpires === true,
    mustChangePassword: raw.mustChangePassword === true,
    userAccountControl,
    lastLogon: later(iso(raw.lastLogon), iso(raw.lastLogonTimestamp)),
    pwdLastSet: iso(raw.pwdLastSet),
    accountExpires: iso(raw.accountExpires),
    whenCreated: iso(raw.whenCreated),
    whenChanged: iso(raw.whenChanged),
  };
  return { ...row, accountState: (raw.accountState as AccountState | undefined) ?? userState(row) };
}

export function toPasswordRow(raw: Raw): PasswordRow {
  return {
    ...toUserRow(raw),
    passwordExpiresAt: iso(raw.passwordExpiresAt),
    daysUntilExpiry: typeof raw.daysUntilExpiry === 'number' ? raw.daysUntilExpiry : null,
  };
}

export function toGroupRow(raw: Raw): GroupRow {
  const flags = Number(raw.groupType) || 0;
  const members = list(raw.member);
  return {
    id: text(raw.dn),
    dn: text(raw.dn),
    name: text(raw.cn) || text(raw.samAccountName),
    cn: text(raw.cn),
    samAccountName: text(raw.samAccountName),
    description: text(raw.description),
    mail: text(raw.mail),
    groupType: (flags & 0x80000000) !== 0 ? 'Security' : 'Distribution',
    groupScope: (flags & 0x4) !== 0 ? 'DomainLocal' : (flags & 0x8) !== 0 ? 'Universal' : 'Global',
    managedBy: text(raw.managedBy),
    memberCount: typeof raw.memberCount === 'number' ? raw.memberCount : members.length,
    membersArePartial: raw.memberIsPartial === true,
    hasPrimaryMembers: raw.hasPrimaryMembers === true,
    members,
    memberOf: list(raw.memberOf),
    whenCreated: iso(raw.whenCreated),
    whenChanged: iso(raw.whenChanged),
  };
}

export function toComputerRow(raw: Raw): ComputerRow {
  const operatingSystem = text(raw.operatingSystem);
  return {
    id: text(raw.dn),
    dn: text(raw.dn),
    name: text(raw.cn) || text(raw.name),
    samAccountName: text(raw.samAccountName),
    dnsHostName: text(raw.dNSHostName),
    operatingSystem,
    operatingSystemVersion: text(raw.operatingSystemVersion),
    kind:
      (Number(raw.userAccountControl) & DOMAIN_CONTROLLER) !== 0
        ? 'dc'
        : /server/i.test(operatingSystem)
          ? 'server'
          : 'workstation',
    description: text(raw.description),
    location: text(raw.location),
    managedBy: text(raw.managedBy),
    memberOf: list(raw.memberOf),
    enabled: raw.enabled !== false,
    lastLogon: iso(raw.lastLogonTimestamp),
    whenCreated: iso(raw.whenCreated),
    whenChanged: iso(raw.whenChanged),
  };
}

export function toOuRow(raw: Raw): OuRow {
  return {
    id: text(raw.dn),
    dn: text(raw.dn),
    name: text(raw.name),
    description: text(raw.description),
    managedBy: text(raw.managedBy),
    blocksInheritance: raw.blocksInheritance === true,
    linkedPolicies: (raw.linkedPolicies as OuRow['linkedPolicies'] | undefined) ?? [],
    whenCreated: iso(raw.whenCreated),
    whenChanged: iso(raw.whenChanged),
  };
}

export function toNamedObject(raw: Raw): NamedObject {
  return {
    dn: text(raw.dn),
    name: text(raw.displayName) || text(raw.cn) || text(raw.samAccountName),
    samAccountName: text(raw.samAccountName),
    mail: text(raw.mail),
    // The server calls everything else a user. A real one always has a logon name.
    kind: raw.type === 'group' || raw.type === 'computer' ? raw.type : raw.samAccountName ? 'user' : 'unknown',
  };
}

/** True when a `?id=` value, a DN or a logon name, means this object. */
export function matchesId(row: { dn: string; samAccountName?: string }, id: string | null | undefined): boolean {
  if (!id) return false;
  return id.includes('=') ? isSameDn(row.dn, id) : row.samAccountName?.toLowerCase() === id.toLowerCase();
}
