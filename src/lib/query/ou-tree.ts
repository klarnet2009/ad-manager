import type { OuRow } from '@/lib/types/dto';
import { dnsDomainFromBaseDn, parentDn, rdnType, rdnValue } from '@/lib/utils/dn-helpers';

export interface OuNode {
  /** The DN. */
  id: string;
  name: string;
  type: 'domain' | 'ou';
  children: OuNode[];
  ou?: OuRow;
}

/** The domain with its OUs below it, sorted by name. An OU whose parent is not in the list hangs on the domain. */
export function buildOuTree(ous: OuRow[], baseDn: string): OuNode {
  const root: OuNode = { id: baseDn, name: dnsDomainFromBaseDn(baseDn) ?? baseDn, type: 'domain', children: [] };
  const nodes = new Map<string, OuNode>([[baseDn.toLowerCase(), root]]);
  for (const ou of ous) nodes.set(ou.dn.toLowerCase(), { id: ou.dn, name: ou.name, type: 'ou', children: [], ou });
  for (const ou of ous) {
    const node = nodes.get(ou.dn.toLowerCase())!;
    const parent = nodes.get(parentDn(ou.dn).toLowerCase()) ?? root;
    if (node !== parent) parent.children.push(node);
  }
  for (const node of nodes.values()) node.children.sort((a, b) => a.name.localeCompare(b.name));
  return root;
}

/**
 * A container as people read it: "Staff / Sales" for OU=Sales,OU=Staff,DC=…,
 * and the domain name for the domain itself. For the place of an object, pass
 * `parentDn(object.dn)`.
 */
export function containerPath(dn: string): string {
  const names: string[] = [];
  let rest = dn;
  while (rest && rdnType(rest) !== 'DC') {
    names.unshift(rdnValue(rest));
    rest = parentDn(rest);
  }
  return names.length > 0 ? names.join(' / ') : (dnsDomainFromBaseDn(dn) ?? dn);
}
