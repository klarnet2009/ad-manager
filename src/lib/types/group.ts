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
  managedBy?: string;            // DN of the manager
  
  // Membership
  member: string[];              // Member DNs
  memberIsPartial?: boolean;     // `member` holds only the first part of a large group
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

export const GroupTypeFlags = {
  SECURITY_ENABLED: 0x80000000,
  GLOBAL_GROUP: 2,
  DOMAIN_LOCAL_GROUP: 4,
  UNIVERSAL_GROUP: 8,
};

export function isSecurityGroup(groupType: number): boolean {
  return (groupType & GroupTypeFlags.SECURITY_ENABLED) !== 0;
}

export function getGroupScope(groupType: number): GroupScope {
  if (groupType & GroupTypeFlags.GLOBAL_GROUP) return GroupScope.GLOBAL;
  if (groupType & GroupTypeFlags.DOMAIN_LOCAL_GROUP) return GroupScope.DOMAIN_LOCAL;
  if (groupType & GroupTypeFlags.UNIVERSAL_GROUP) return GroupScope.UNIVERSAL;
  return GroupScope.GLOBAL; // Default
}

export function getGroupTypeLabel(groupType: number): string {
  const isSecurity = isSecurityGroup(groupType);
  const scope = getGroupScope(groupType);
  
  const scopeLabel = scope === GroupScope.GLOBAL ? 'Global' :
                     scope === GroupScope.DOMAIN_LOCAL ? 'Domain Local' :
                     'Universal';
  
  return isSecurity ? `Security (${scopeLabel})` : `Distribution (${scopeLabel})`;
}
