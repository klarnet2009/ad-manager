/**
 * Active Directory User Type Definitions
 */

import type { AccountState } from '../utils/account-status';

export interface ADUser {
  // Core attributes
  dn: string;                    // Distinguished Name
  cn: string;                    // Common Name
  samAccountName: string;        // Login name
  userPrincipalName: string;     // UPN
  objectClass: string[];

  // Contact information
  givenName: string;             // First name
  sn: string;                    // Last name
  displayName: string;           // Display name
  description?: string;
  mail: string;                  // Email
  proxyAddresses?: string[];     // Proxy addresses
  telephoneNumber: string;
  mobile: string;

  // Account information
  userAccountControl: number;    // Account flags
  enabled?: boolean;
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  /** The one state to show: disabled, else expired, else locked, else active. */
  accountState?: AccountState;
  /** Set only while the account is locked. Undefined when the lock state cannot be read. */
  lockedAt?: Date | null;
  accountExpires: Date | null;
  pwdLastSet: Date | null;
  lastLogon: Date | null;
  lastLogonTimestamp: Date | null;

  // Organizational
  department: string;
  title: string;
  company: string;
  manager: string;               // DN of manager
  physicalDeliveryOfficeName: string;

  // Address
  streetAddress: string;
  l: string;                     // City
  st: string;                    // State/Province
  postalCode: string;
  co: string;                    // Country

  // Groups
  memberOf: string[];            // Group DNs

  // Metadata
  whenCreated: Date;
  whenChanged: Date;
  objectGUID: Buffer;
  objectSid: Buffer;
}

export interface CreateUserInput {
  samAccountName: string;
  userPrincipalName: string;
  givenName: string;
  sn: string;
  displayName: string;
  description?: string;
  password?: string;             // Required unless enabled is false
  enabled?: boolean;             // Default: true
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;  // Default: true, unless the password never expires
  mail?: string;
  department?: string;
  title?: string;
  company?: string;
  manager?: string;
  streetAddress?: string;
  l?: string;
  st?: string;
  postalCode?: string;
  co?: string;
  telephoneNumber?: string;
  mobile?: string;
  physicalDeliveryOfficeName?: string;
  memberOf?: string[];
  /** The container for the new account. Default: the configured search base for users. */
  ou?: string;
}

export interface UpdateUserInput {
  userPrincipalName?: string;
  givenName?: string;
  sn?: string;
  displayName?: string;
  description?: string;
  mail?: string;
  proxyAddresses?: string[];
  department?: string;
  title?: string;
  company?: string;
  manager?: string;
  streetAddress?: string;
  l?: string;
  st?: string;
  postalCode?: string;
  co?: string;
  telephoneNumber?: string;
  mobile?: string;
  physicalDeliveryOfficeName?: string;
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  enabled?: boolean;
  /** ISO date and time after which the account cannot sign in; '' for never. */
  accountExpiresAt?: string;
}

export interface UserAccountControl {
  SCRIPT: number;                // 0x0001
  ACCOUNTDISABLE: number;        // 0x0002
  HOMEDIR_REQUIRED: number;      // 0x0008
  LOCKOUT: number;               // 0x0010
  PASSWD_NOTREQD: number;       // 0x0020
  PASSWD_CANT_CHANGE: number;    // 0x0040
  ENCRYPTED_TEXT_PWD_ALLOWED: number; // 0x0080
  TEMP_DUPLICATE_ACCOUNT: number; // 0x0100
  NORMAL_ACCOUNT: number;        // 0x0200
  INTERDOMAIN_TRUST_ACCOUNT: number; // 0x0800
  WORKSTATION_TRUST_ACCOUNT: number; // 0x1000
  SERVER_TRUST_ACCOUNT: number; // 0x2000
  DONT_EXPIRE_PASSWORD: number;  // 0x10000
  MNS_LOGON_ACCOUNT: number;    // 0x20000
  SMARTCARD_REQUIRED: number;    // 0x40000
  TRUSTED_FOR_DELEGATION: number; // 0x80000
  NOT_DELEGATED: number;         // 0x100000
  USE_DES_KEY_ONLY: number;      // 0x200000
  DONT_REQ_PREAUTH: number;      // 0x400000
  PASSWORD_EXPIRED: number;      // 0x800000
  TRUSTED_TO_AUTH_FOR_DELEGATION: number; // 0x1000000
}

export const UserAccountControlFlags: UserAccountControl = {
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
