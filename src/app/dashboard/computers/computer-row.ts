export interface Computer {
  id: string;
  name: string;
  dnsHostName: string;
  operatingSystem: string;
  operatingSystemVersion: string;
  description: string;
  location: string;
  managedBy: string;
  enabled: boolean;
  lastLogon: string;
  whenCreated: string;
  whenChanged: string;
  distinguishedName: string;
  memberOf: string[];
}

/** One shape for list rows and for a single computer opened by link. */
export function toComputerRow(c: any, index = 0): Computer {
  return {
    id: c.dn || String(index),
    name: c.cn || c.name || '',
    dnsHostName: c.dNSHostName || '',
    operatingSystem: c.operatingSystem || '',
    operatingSystemVersion: c.operatingSystemVersion || '',
    description: c.description || '',
    location: c.location || '',
    managedBy: c.managedBy || '',
    enabled: c.enabled !== false,
    lastLogon: c.lastLogonTimestamp || '',
    whenCreated: c.whenCreated || '',
    whenChanged: c.whenChanged || '',
    distinguishedName: c.dn || '',
    memberOf: c.memberOf || [],
  };
}

const EDITABLE = ['description', 'location', 'managedBy'] as const;

/** Only the edited fields. An empty string means "clear the attribute". */
export function computerChanges(original: Computer, current: Computer) {
  const changes: Partial<Record<(typeof EDITABLE)[number], string>> = {};
  for (const key of EDITABLE) {
    const next = current[key].trim();
    if (next !== original[key].trim()) changes[key] = next;
  }
  return changes;
}
