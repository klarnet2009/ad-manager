/**
 * Group Policy Client-Side Extension (CSE) registry.
 *
 * The `gPCMachineExtensionNames` / `gPCUserExtensionNames` LDAP attributes on a
 * groupPolicyContainer object encode which categories of settings a GPO
 * configures. The value is a list of bracketed groups, e.g.:
 *
 *   [{CSE-GUID}{TOOL-GUID}...][{CSE-GUID}{TOOL-GUID}...]
 *
 * Within each `[...]` group the FIRST GUID is the client-side-extension (CSE)
 * GUID identifying the setting category; any subsequent GUIDs are tool/snap-in
 * GUIDs and are ignored here.
 *
 * This lets us surface an honest, read-only "which categories are configured"
 * summary entirely from LDAP, without touching SYSVOL (registry.pol, etc.).
 */

/**
 * Well-known CSE GUID → human-readable category name.
 * Keys are the GUID uppercased with braces stripped, used for direct lookup.
 */
export const CSE_CATEGORY_BY_GUID: Record<string, string> = {
  '35378EAC-683F-11D2-A89A-00C04FBBCFA2': 'Registry (Administrative Templates)',
  '827D319E-6EAC-11D0-8D20-00A0C90F27C3': 'Security Settings',
  // In the two default policies of every domain.
  '827D319E-6EAC-11D2-A4EA-00C04F79F83A': 'Security Settings',
  '3060E8CE-7020-11D2-842D-00C04FA372D4': 'Remote Installation Services',
  '3060E8D0-7020-11D2-842D-00C04FA372D4': 'Remote Installation Services',
  '803E14A0-B4FB-11D0-A0D0-00A0C90F574B': 'Software Installation',
  '25537BA6-77A8-11D2-9B6C-0000F8080861': 'Folder Redirection',
  '42B5FAAE-6536-11D2-AE5A-0000F87571E3': 'Scripts',
  'B1BE8D72-6EAC-11D2-A4EA-00C04F79F83A': 'Security (EFS Recovery)',
  'A2E30F80-D7DE-11D2-BBDE-00C04F86AE3B': 'Internet Explorer Maintenance',
  'E437BC1C-AA7D-11D2-A382-00C04F991E27': 'IP Security',
  '3610EDA5-77EF-11D2-8DC5-00C04FA31A66': 'Microsoft Disk Quota',
  '426031C0-0B47-4852-B0CA-AC3D37BFCB39': 'QoS Packet Scheduler',
  'C6DC5466-785A-11D2-84D0-00C04FB169F7': 'Software Installation (alt)',
  '7933F41E-56F8-41D6-A31C-4148A711EE93': 'Windows Search / Group Policy',
  '0F6B957E-509E-11D1-A7CC-0000F87571E3': 'Tool: GP Restricted Groups',
  '0ACDD40C-75AC-BAA0-A5FB-A2FD4B99DB75': 'Wireless Group Policy',
  '4CFB60C1-FAA6-47F1-89AA-0B18730C9FD3': 'Internet Explorer Zonemapping',
  '7B849A69-220F-451E-B3FE-2CB811AF94AE': 'Internet Explorer User Accelerators',
  '728EE579-943C-4519-9EF7-AB56765798ED': 'Group Policy Preferences: Data Sources',
  '91FBB303-0CD5-4055-BF42-E512A681B325': 'Group Policy Preferences: Services',
  'E47248BA-94CC-49C4-BBB5-9EB7F05183D0': 'Group Policy Preferences: Network Options',
  'E4F48E54-F38D-4884-BFB9-D4D2E5729C18': 'Group Policy Preferences: Shortcuts',
  'E5094040-C46C-4115-B030-04FB2E545B00': 'Group Policy Preferences: Regional Options',
  'E62688F0-25FD-4C90-BFF5-F508B9D2E31F': 'Group Policy Preferences: Power Options',
  'B087BE9D-ED37-454F-AF9C-04291E351182': 'Group Policy Preferences: Registry',
  'BC75B1ED-5833-4858-9BB8-CBF0B166DF9D': 'Group Policy Preferences: Printers',
  '74EE6C03-5363-4554-B161-627540339CAB': 'Group Policy Preferences: Ini Files',
  '0E28E245-9368-4853-AD84-6DA3BA35BB75': 'Group Policy Preferences: Environment',
  'CDEAFC3D-948D-49DD-AB12-E578BA4AF7AA': 'Group Policy Preferences: Mapped Drives',
  '6232C319-91AC-4931-9385-E70C2B099F0E': 'Group Policy Preferences: Folders',
  '7150F9BF-48AD-4DA4-A49C-29EF4A8369BA': 'Group Policy Preferences: Files',
  'A3F3E39B-5D83-4940-B954-28315B82F0A8': 'Group Policy Preferences: Folder Options',
  'AADCED64-746C-4633-A97C-D61349046527': 'Group Policy Preferences: Scheduled Tasks',
  'CAB54552-DEEA-4691-817E-ED4A4D1AFC72': 'Group Policy Preferences: Applications',
  'CF7639F3-ABA2-41DB-97F2-81E2C5DBFC5D': 'Group Policy Preferences: Internet Settings',
  'C418DD9D-0D14-4EFB-8FBF-CFE535C8FAC7': 'Group Policy Preferences: Devices',
  'F9C77450-3A41-477E-9310-9ACD617BD9E3': 'Group Policy Preferences: Local Users and Groups',
  'F3CCC681-B74C-4060-9F26-CD84525DCA2A': 'Group Policy Preferences: Start Menu',
};

/**
 * Resolve a single CSE GUID (any casing, with or without braces) to its
 * human-readable category. Unknown GUIDs get a generic, still-meaningful label
 * so they are surfaced rather than silently dropped.
 */
function resolveCseCategory(guid: string): string {
  const normalized = guid.replace(/[{}]/g, '').trim().toUpperCase();
  const known = CSE_CATEGORY_BY_GUID[normalized];
  if (known) return known;
  const short = normalized.slice(0, 8);
  return `Other (${short}…)`;
}

/**
 * Parse a `gPCMachineExtensionNames` / `gPCUserExtensionNames` attribute value
 * into a sorted, de-duplicated list of setting-category names.
 *
 * @param raw The raw attribute string (e.g. `[{GUID}{GUID}][{GUID}{GUID}]`).
 * @returns Sorted, de-duped category names. Empty array for null/empty input.
 */
export function parseExtensionNames(raw: string | null | undefined): string[] {
  if (!raw || typeof raw !== 'string') return [];

  const categories = new Set<string>();

  // Each bracketed group is `[{CSE-GUID}{tool-GUID}...]`.
  const groupRegex = /\[([^\]]*)\]/g;
  let groupMatch: RegExpExecArray | null;

  while ((groupMatch = groupRegex.exec(raw)) !== null) {
    const groupBody = groupMatch[1];
    // The FIRST `{...}` in the group is the CSE GUID; ignore the rest.
    const firstGuidMatch = groupBody.match(/\{([^}]+)\}/);
    if (!firstGuidMatch) continue;
    categories.add(resolveCseCategory(firstGuidMatch[1]));
  }

  return Array.from(categories).sort((a, b) => a.localeCompare(b));
}
