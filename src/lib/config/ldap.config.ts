/**
 * LDAP Configuration
 */

import type { LDAPConfig } from '../types';

/**
 * Default LDAP configuration
 */
export const defaultLDAPConfig: Partial<LDAPConfig> = {
  tlsOptions: {
    rejectUnauthorized: process.env.NODE_ENV === 'production',
  },
};

/**
 * LDAP search bases for different object types. Read on every use, because the
 * setup wizard sets these variables in the running process.
 */
export const LDAPSearchBases = {
  get users() {
    return process.env.LDAP_USERS_BASE || process.env.LDAP_SEARCH_BASE || '';
  },
  get groups() {
    return process.env.LDAP_GROUPS_BASE || process.env.LDAP_SEARCH_BASE || '';
  },
  get computers() {
    return process.env.LDAP_COMPUTERS_BASE || process.env.LDAP_SEARCH_BASE || '';
  },
  get gpos() {
    return process.env.LDAP_GPOS_BASE || `CN=Policies,CN=System,${process.env.LDAP_SEARCH_BASE || ''}`;
  },
};

/**
 * LDAP attributes to retrieve for users
 */
export const UserAttributes = [
  'dn',
  'cn',
  'samAccountName',
  'userPrincipalName',
  'objectClass',
  'givenName',
  'sn',
  'displayName',
  'mail',
  'proxyAddresses',
  'telephoneNumber',
  'mobile',
  'userAccountControl',
  'accountExpires',
  'pwdLastSet',
  'lastLogon',
  'lastLogonTimestamp',
  'department',
  'title',
  'company',
  'manager',
  'physicalDeliveryOfficeName',
  'streetAddress',
  'l',
  'st',
  'postalCode',
  'co',
  'memberOf',
  'whenCreated',
  'whenChanged',
  'objectGUID',
  'objectSid',
  'description',
];

/**
 * LDAP attributes to retrieve for groups
 */
export const GroupAttributes = [
  'dn',
  'cn',
  'samAccountName',
  'objectClass',
  'groupType',
  'description',
  'member',
  'memberOf',
  'managedBy',
  'whenCreated',
  'whenChanged',
  'objectGUID',
  'objectSid',
];

/**
 * LDAP attributes to retrieve for GPOs
 */
export const GPOAttributes = [
  'dn',
  'cn',
  'displayName',
  'description',
  'gPCFileSysPath',
  'versionNumber',
  'flags',
  'gPCMachineExtensionNames',
  'gPCUserExtensionNames',
  'functionalityVersion',
  'whenCreated',
  'whenChanged',
  'objectGUID',
  'objectClass',
];

/**
 * GPO object class
 */
export const GPOObjectClass = 'groupPolicyContainer';

/**
 * Default pagination settings
 */
export const PaginationDefaults = {
  page: 1,
  pageSize: 20,
  maxPageSize: 100,    // Maximum allowed page size
  maxSearchResults: 1000,  // Maximum total results
};

/**
 * LDAP Page Size Configuration
 * 
 * serverPageSize: Controls how many results LDAP server returns per page
 * maxResults: Global cap on total results to prevent memory exhaustion
 * 
 * These limits protect against:
 * - Large result sets causing memory issues
 * - Long-running queries affecting performance
 * - Potential DoS from large searches
 */
export const LDAPSearchLimits = {
  pageSize: 100,        // LDAP paged search size
  maxResults: 10000,    // Maximum total results per query
  timeout: 30000,       // Search timeout in ms
  serverPageSize: 1000, // Server-side page size hint
};

/**
 * LDAP connection settings
 */
export const LDAPConnectionSettings = {
  timeout: 30000,
  maxRetries: 3,
  retryDelay: 1000,
  idleTimeout: 300000,
};

/**
 * User account control flags
 */
export const UserAccountControlFlags = {
  SCRIPT: 0x0001,
  ACCOUNTDISABLE: 0x0002,
  HOMEDIR_REQUIRED: 0x0008,
  LOCKOUT: 0x0010,
  PASSWD_NOTREQD: 0x0020,
  PASSWD_CANT_CHANGE: 0x0040,
  ENCRYPTED_TEXT_PWD_ALLOWED: 0x0080,
  TEMP_DUPLICATE_ACCOUNT: 0x0100,
  NORMAL_ACCOUNT: 0x0200,
  INTERDOMAIN_TRUST_ACCOUNT: 0x0800,
  WORKSTATION_TRUST_ACCOUNT: 0x1000,
  SERVER_TRUST_ACCOUNT: 0x2000,
  DONT_EXPIRE_PASSWORD: 0x10000,
  MNS_LOGON_ACCOUNT: 0x20000,
  SMARTCARD_REQUIRED: 0x40000,
  TRUSTED_FOR_DELEGATION: 0x80000,
  NOT_DELEGATED: 0x100000,
  USE_DES_KEY_ONLY: 0x200000,
  DONT_REQ_PREAUTH: 0x400000,
  PASSWORD_EXPIRED: 0x800000,
  TRUSTED_TO_AUTH_FOR_DELEGATION: 0x1000000,
};

/**
 * Account state of a new user until its password is set
 */
export const DefaultUserAccountControl =
  UserAccountControlFlags.NORMAL_ACCOUNT |
  UserAccountControlFlags.ACCOUNTDISABLE;

/**
 * Group type flags
 */
export const GroupTypeFlags = {
  SECURITY_ENABLED: 0x80000000,
  GLOBAL_GROUP: 2,
  DOMAIN_LOCAL_GROUP: 4,
  UNIVERSAL_GROUP: 8,
};

/**
 * Default group type values
 */
export const DefaultGroupTypes = {
  SECURITY_GLOBAL: GroupTypeFlags.SECURITY_ENABLED | GroupTypeFlags.GLOBAL_GROUP,
  SECURITY_DOMAIN_LOCAL: GroupTypeFlags.SECURITY_ENABLED | GroupTypeFlags.DOMAIN_LOCAL_GROUP,
  SECURITY_UNIVERSAL: GroupTypeFlags.SECURITY_ENABLED | GroupTypeFlags.UNIVERSAL_GROUP,
  DISTRIBUTION_GLOBAL: GroupTypeFlags.GLOBAL_GROUP,
  DISTRIBUTION_DOMAIN_LOCAL: GroupTypeFlags.DOMAIN_LOCAL_GROUP,
  DISTRIBUTION_UNIVERSAL: GroupTypeFlags.UNIVERSAL_GROUP,
};
