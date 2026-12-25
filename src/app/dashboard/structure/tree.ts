import type { OuNode } from '@/lib/query';
import { isSameDn } from '@/lib/utils/dn-scope';

function pathTo(node: OuNode, isIt: (id: string) => boolean): OuNode[] {
  if (isIt(node.id)) return [node];
  for (const child of node.children) {
    const below = pathTo(child, isIt);
    if (below.length > 0) return [node, ...below];
  }
  return [];
}

/** The nodes from the domain down to the one with this DN, or nothing. Only when no text is equal are the DNs compared by meaning, which is slow: a sign such as # can be written in two ways. */
export function findPath(root: OuNode, dn: string): OuNode[] {
  const wanted = dn.toLowerCase();
  const path = pathTo(root, (id) => id.toLowerCase() === wanted);
  return path.length > 0 ? path : pathTo(root, (id) => isSameDn(id, dn));
}

/**
 * The part of the tree with names that contain the term. The way to a match is
 * in `opened`. A match keeps all its children, closed when none of them matches.
 */
export function filterTree(root: OuNode, term: string): { nodes: OuNode[]; opened: Set<string> } {
  const wanted = term.toLowerCase();
  const opened = new Set<string>();
  const visit = (node: OuNode): OuNode | null => {
    const isMatch = node.name.toLowerCase().includes(wanted);
    const below = node.children.map(visit);
    const found = below.filter((child) => child !== null);
    if (found.length > 0) opened.add(node.id);
    if (!isMatch) return found.length > 0 ? { ...node, children: found } : null;
    return { ...node, children: node.children.map((child, index) => below[index] ?? child) };
  };
  const top = visit(root);
  return { nodes: top ? [top] : [], opened };
}
