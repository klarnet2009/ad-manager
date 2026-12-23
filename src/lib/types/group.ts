/**
 * Active Directory Group Type Definitions
 */

export interface ADGroup {
  // Core attributes
  dn: string;
  cn: string;
  samAccountName: string;
  objectClass: string[];
  
  // Group information
  groupType: number;             // Security/Distribution, etc.
  groupScope: number;            // Global/DomainLocal/Universal
  description: string;
  mail?: string;
  managedBy?: string;            // DN of the manager
  
  // Membership
  member: string[];              // Member DNs
  memberCount?: number;          // A lower bound while `memberIsPartial` is set
  memberIsPartial?: boolean;     // `member` holds only the first part of a large group
  hasPrimaryMembers?: boolean;   // Accounts belong to it through primaryGroupID, which `member` does not hold
  memberOf: string[];            // Parent groups
  
  // Metadata
  whenCreated: Date;
  whenChanged: Date;
  objectGUID: Buffer;
  objectSid: Buffer;
}

export interface CreateGroupInput {
  samAccountName: string;
  cn: string;
  description?: string;
  groupType: GroupType;
  groupScope: GroupScope;
  managedBy?: string;
  /** DN of the place. Without it, the place for groups from the settings. */
  ou?: string;
}

export interface UpdateGroupInput {
  description?: string;
  managedBy?: string;
}

export enum GroupType {
  SECURITY = -2147483648,        // SECURITY_ENABLED (0x80000000)
  DISTRIBUTION = 0,
  SECURITY_GLOBAL = -2147483646, // SECURITY_ENABLED | GLOBAL_GROUP
  SECURITY_DOMAIN_LOCAL = -2147483644, // SECURITY_ENABLED | DOMAIN_LOCAL_GROUP
  SECURITY_UNIVERSAL = -2147483640, // SECURITY_ENABLED | UNIVERSAL_GROUP
  DISTRIBUTION_GLOBAL = 2,       // GLOBAL_GROUP
  DISTRIBUTION_DOMAIN_LOCAL = 4, // DOMAIN_LOCAL_GROUP
  DISTRIBUTION_UNIVERSAL = 8,    // UNIVERSAL_GROUP
}

export enum GroupScope {
  GLOBAL = 2,
  DOMAIN_LOCAL = 4,
  UNIVERSAL = 8,
}
