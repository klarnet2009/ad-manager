/**
 * The group settings ADMIN_GROUPS, OPERATOR_GROUPS and ALLOWED_LOGIN_GROUPS.
 * Shared by sign-in, the Tier-0 check and the check at start.
 */

export const DEFAULT_ADMIN_GROUPS = 'Domain Admins,Enterprise Admins';

// Built-in groups are matched by RID, so a renamed or localized one still works
// and another group with the same name does not count.
export const WELL_KNOWN_GROUP_RIDS: Record<string, number> = {
  'domain admins': 512,
  'enterprise admins': 519,
};

/** Entries are names, SIDs or full DNs, separated by `;` or by `,`. */
export function parseGroupSetting(value: string | undefined, fallback: string): string[] {
  const setting = value?.trim() || fallback;
  return setting
    .split(setting.includes(';') ? ';' : /,(?!\s*(?:CN|OU|DC)=)/i)
    .map((group) => group.trim())
    .filter(Boolean);
}

export function isSid(group: string): boolean {
  return /^S-1-[\d-]+$/i.test(group);
}
