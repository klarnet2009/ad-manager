import type { OuNode } from '@/lib/query';

/** The nodes from the domain down to the one with this DN, or nothing. DNs compare without case. */
export function findPath(node: OuNode, dn: string): OuNode[] {
  if (node.id.toLowerCase() === dn.toLowerCase()) return [node];
  for (const child of node.children) {
    const below = findPath(child, dn);
    if (below.length > 0) return [node, ...below];
  }
  return [];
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
