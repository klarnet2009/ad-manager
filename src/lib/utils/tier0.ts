/**
 * Tier-0 Active Directory Security Classifications & Safeguard Helpers
 *
 * Tier-0 assets include domain controllers, directory administrators,
 * and high-privilege built-in security groups whose compromise equates to full
 * Active Directory forest takeover.
 */

export const TIER0_GROUP_NAMES = [
  'domain admins',
  'enterprise admins',
  'schema admins',
  'administrators',
  'account operators',
  'backup operators',
  'server operators',
  'print operators',
  'group policy creator owners',
  'domain controllers',
  'read-only domain controllers',
  'enterprise read-only domain controllers',
  'key admins',
  'enterprise key admins',
  'cert publishers',
] as const;

export const TIER0_USER_NAMES = [
  'administrator',
  'krbtgt',
] as const;

export const TIER0_DN_SUBSTRINGS = [
  'cn=domain admins,',
  'cn=enterprise admins,',
  'cn=schema admins,',
  'cn=administrators,',
  'cn=account operators,',
  'cn=backup operators,',
  'cn=server operators,',
  'cn=print operators,',
  'cn=group policy creator owners,',
  'cn=domain controllers,',
  'cn=read-only domain controllers,',
  'cn=enterprise read-only domain controllers,',
  'cn=key admins,',
  'cn=enterprise key admins,',
  'cn=cert publishers,',
] as const;

/**
 * Checks if a group name or distinguishedName is a Tier-0 Active Directory security group.
 */
export function isTierZeroGroup(nameOrDn: string | null | undefined): boolean {
  if (!nameOrDn || typeof nameOrDn !== 'string') return false;
  const lower = nameOrDn.toLowerCase().trim();

  // Direct name match
  for (const groupName of TIER0_GROUP_NAMES) {
    if (lower === groupName) return true;
  }

  // DN substring check
  for (const fragment of TIER0_DN_SUBSTRINGS) {
    if (lower.includes(fragment)) return true;
  }

  // CN= check on standard DN
  const match = lower.match(/^cn=([^,]+)/);
  if (match) {
    const cn = match[1].trim();
    for (const groupName of TIER0_GROUP_NAMES) {
      if (cn === groupName) return true;
    }
  }

  return false;
}

/**
 * Checks if a user object, username, or memberOf array belongs to Tier-0.
 */
export function isTierZeroUser(
  user:
    | { samAccountName?: string; memberOf?: string[]; dn?: string }
    | string
    | null
    | undefined
): boolean {
  if (!user) return false;

  if (typeof user === 'string') {
    const lower = user.toLowerCase().trim();
    for (const name of TIER0_USER_NAMES) {
      if (lower === name) return true;
    }
    return false;
  }

  // Check samAccountName
  if (user.samAccountName) {
    const lowerName = user.samAccountName.toLowerCase().trim();
    for (const name of TIER0_USER_NAMES) {
      if (lowerName === name) return true;
    }
  }

  // Check DN
  if (user.dn) {
    const lowerDn = user.dn.toLowerCase();
    for (const fragment of TIER0_DN_SUBSTRINGS) {
      if (lowerDn.includes(fragment)) return true;
    }
  }

  // Check memberOf groups
  if (Array.isArray(user.memberOf)) {
    for (const groupDn of user.memberOf) {
      if (isTierZeroGroup(groupDn)) return true;
    }
  }

  return false;
}

/**
 * Universal entity Tier-0 checker.
 */
export function isTierZeroEntity(
  entity:
    | { name?: string; samAccountName?: string; dn?: string; memberOf?: string[]; cn?: string }
    | string
    | null
    | undefined
): boolean {
  if (!entity) return false;

  if (typeof entity === 'string') {
    return isTierZeroGroup(entity) || isTierZeroUser(entity);
  }

  const name = entity.name || entity.samAccountName || entity.cn;
  if (name && (isTierZeroGroup(name) || isTierZeroUser(name))) {
    return true;
  }

  if (entity.dn && (isTierZeroGroup(entity.dn) || isTierZeroUser(entity.dn))) {
    return true;
  }

  if (Array.isArray(entity.memberOf)) {
    for (const group of entity.memberOf) {
      if (isTierZeroGroup(group)) return true;
    }
  }

  return false;
}
