import { toGroupRow, type NamedObject, type Raw } from '@/lib/types/dto';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { isDnInUserScope } from '@/lib/utils/dn-scope';
import { api, objectUrl } from './api';
import { fetchDirectoryNames } from './use-search';

const domainOf = (dn: string) => dn.match(/(?:DC=[^,]+,?)+$/i)?.[0].toLowerCase() ?? '';

/**
 * Whether the server reads and changes this member. It refuses a whole request for one DN outside
 * its base, so leave the others out. `baseDn` comes from `useOus`; without it, the domain of the group counts.
 */
export function memberReach(groupDn: string, memberDn: string, baseDn?: string): 'ours' | 'out of scope' | 'another domain' {
  if (isDnInUserScope(memberDn, baseDn || domainOf(groupDn))) return 'ours';
  return domainOf(memberDn) === domainOf(groupDn) ? 'out of scope' : 'another domain';
}

/** All direct members of a group as they are now, for an export. Who cannot be found is there with its DN. */
export async function fetchGroupMembers(groupDn: string, baseDn?: string): Promise<NamedObject[]> {
  const { members } = toGroupRow(await api<Raw>(objectUrl('groups', groupDn)));
  const found = await fetchDirectoryNames(members.filter((dn) => memberReach(groupDn, dn, baseDn) === 'ours'));
  const byDn = new Map(found.map((member) => [member.dn.toLowerCase(), member]));
  return members
    .map((dn): NamedObject => byDn.get(dn.toLowerCase()) ?? { dn, name: rdnValue(dn), samAccountName: '', mail: '', kind: 'unknown' })
    .sort((a, b) => a.name.localeCompare(b.name));
}
