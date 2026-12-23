'use client';

import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { SearchField, TreeView } from '@/components/ui';
import type { OuNode } from '@/lib/query';
import { filterTree } from './tree';

interface OuTreePaneProps {
  tree: OuNode;
  selectedId?: string;
  onSelect: (dn: string) => void;
  expandedIds: ReadonlySet<string>;
  onExpandedChange: (ids: Set<string>) => void;
  rowMenu?: (node: OuNode) => ReactNode;
}

const NONE: ReadonlySet<string> = new Set();

/** The filter over the tree. While it is set, the tree is open where something matches and keeps its own state for later. */
export default function OuTreePane({ tree, selectedId, onSelect, expandedIds, onExpandedChange, rowMenu }: OuTreePaneProps) {
  const [text, setText] = useState('');
  const term = text.trim();
  const filtered = useMemo(() => (term ? filterTree(tree, term) : null), [tree, term]);
  /** What was opened or closed by hand under this filter. */
  const [byHand, setByHand] = useState<{ term: string; ids: ReadonlySet<string> }>({ term: '', ids: NONE });
  const nodes = filtered?.nodes ?? [tree];
  const expanded = !filtered ? expandedIds : byHand.term === term ? byHand.ids : filtered.opened;

  const onKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && !(e.key === 'Enter' && filtered)) return;
    e.preventDefault();
    e.stopPropagation();
    const rows = e.currentTarget.parentElement!;
    if (e.key === 'ArrowDown') return rows.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
    const first = firstMatch(nodes, term.toLowerCase());
    if (first) onSelect(first.id);
  };

  return (
    <>
      <div className="shrink-0 px-[var(--page-x)] pt-3 pb-2" onKeyDownCapture={onKeyDownCapture}>
        <SearchField label="Filter OUs" value={text} onChange={setText} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-[calc(var(--page-x)-0.375rem)] pb-4">
        <TreeView
          aria-label="Organizational units"
          data={nodes}
          selectedId={selectedId}
          onSelect={(node) => onSelect(node.id)}
          expandedIds={expanded}
          onExpandedChange={(ids) => (filtered ? setByHand({ term, ids }) : onExpandedChange(ids))}
          rowMenu={rowMenu}
        />
        {nodes.length === 0 && <p className="px-1.5 py-1 text-sm break-words text-[var(--color-text-secondary)]">No OU name contains “{term}”</p>}
      </div>
    </>
  );
}

function firstMatch(nodes: OuNode[], term: string): OuNode | undefined {
  for (const node of nodes) {
    const found = node.name.toLowerCase().includes(term) ? node : firstMatch(node.children, term);
    if (found) return found;
  }
  return undefined;
}
