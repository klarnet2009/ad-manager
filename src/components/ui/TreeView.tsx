'use client';

/**
 * A tree of folders. A click on a row chooses it and nothing else; the arrow at
 * its start, a double click and the arrow keys open and close a branch. Tab
 * stops once, at the row that the keys were on last.
 */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { ChevronRight, Folder, FolderOpen, Globe, MoreHorizontal } from 'lucide-react';
import { IconButton } from './Button';
import DropdownMenu from './DropdownMenu';

export interface TreeNode {
  id: string;
  name: string;
  type: 'domain' | 'ou';
  children: TreeNode[];
}

export interface TreeViewProps<Node extends TreeNode> {
  data: Node[];
  selectedId?: string;
  onSelect: (node: Node) => void;
  expandedIds: ReadonlySet<string>;
  onExpandedChange: (ids: Set<string>) => void;
  /** `DropdownMenuItem`s for one node, or nothing. */
  rowMenu?: (node: Node) => ReactNode;
  'aria-label': string;
}

interface Line<Node> {
  node: Node;
  level: number;
  parentId?: string;
  position: number;
  siblings: number;
  isOpen: boolean;
}

function toLines<Node extends TreeNode>(nodes: Node[], expanded: ReadonlySet<string>, level = 1, parentId?: string): Line<Node>[] {
  return nodes.flatMap((node, index) => {
    const isOpen = node.children.length > 0 && expanded.has(node.id);
    return [
      { node, level, parentId, position: index + 1, siblings: nodes.length, isOpen },
      ...(isOpen ? toLines(node.children as Node[], expanded, level + 1, node.id) : []),
    ];
  });
}

export default function TreeView<Node extends TreeNode>({
  data,
  selectedId,
  onSelect,
  expandedIds,
  onExpandedChange,
  rowMenu,
  'aria-label': label,
}: TreeViewProps<Node>) {
  const treeRef = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => toLines(data, expandedIds), [data, expandedIds]);

  // The row for the keys. A new choice from elsewhere takes it along.
  const [active, setActive] = useState(selectedId);
  const [seen, setSeen] = useState(selectedId);
  if (seen !== selectedId) {
    setSeen(selectedId);
    setActive(selectedId);
  }
  const at = (id?: string) => lines.findIndex((line) => line.node.id === id);
  const activeIndex = Math.max(0, at(active) >= 0 ? at(active) : at(selectedId));

  const rowAt = (index: number) => treeRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  const goTo = (index: number) => {
    if (!lines[index]) return;
    setActive(lines[index].node.id);
    const row = rowAt(index);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'nearest' });
  };

  useEffect(() => {
    treeRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  const toggle = (id: string) => {
    const next = new Set(expandedIds);
    if (!next.delete(id)) next.add(id);
    onExpandedChange(next);
  };

  const lineOf = (target: EventTarget) => {
    const row = (target as Element).closest<HTMLElement>('[data-index]');
    return row ? lines[Number(row.dataset.index)] : undefined;
  };

  const onClick = (e: MouseEvent) => {
    const line = lineOf(e.target);
    if (!line || (e.target as Element).closest('[data-menu]')) return;
    setActive(line.node.id);
    if ((e.target as Element).closest('[data-toggle]')) toggle(line.node.id);
    // The second click of a double click opens the branch and chooses nothing again.
    else if (e.detail < 2) onSelect(line.node);
  };

  const onDoubleClick = (e: MouseEvent) => {
    const line = lineOf(e.target);
    if (line?.node.children.length && !(e.target as Element).closest('[data-toggle], [data-menu]')) toggle(line.node.id);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const row = e.target as HTMLElement;
    const line = lineOf(row);
    // Keys of the menu inside a row belong to the menu.
    if (!line || !row.matches('[data-index]') || e.ctrlKey || e.metaKey || e.altKey) return;
    const index = Number(row.dataset.index);
    const { node, isOpen } = line;
    switch (e.key) {
      case 'ArrowDown':
        goTo(index + 1);
        break;
      case 'ArrowUp':
        goTo(index - 1);
        break;
      case 'Home':
        goTo(0);
        break;
      case 'End':
        goTo(lines.length - 1);
        break;
      case 'ArrowRight':
        if (isOpen) goTo(index + 1);
        else if (node.children.length > 0) toggle(node.id);
        break;
      case 'ArrowLeft':
        if (isOpen) toggle(node.id);
        else goTo(at(line.parentId));
        break;
      case 'Enter':
      case ' ':
        onSelect(node);
        break;
      case 'ContextMenu':
      case 'F10':
        if (e.key === 'F10' && !e.shiftKey) return;
        row.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.click();
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  return (
    <div ref={treeRef} role="tree" aria-label={label} onClick={onClick} onDoubleClick={onDoubleClick} onKeyDown={onKeyDown} className="space-y-px">
      {lines.map((line, index) => (
        <Row
          key={line.node.id}
          index={index}
          node={line.node}
          level={line.level}
          position={line.position}
          siblings={line.siblings}
          isOpen={line.isOpen}
          isSelected={line.node.id === selectedId}
          isActive={index === activeIndex}
          rowMenu={rowMenu as RowProps['rowMenu']}
        />
      ))}
    </div>
  );
}

interface RowProps {
  index: number;
  node: TreeNode;
  level: number;
  position: number;
  siblings: number;
  isOpen: boolean;
  isSelected: boolean;
  isActive: boolean;
  rowMenu?: (node: TreeNode) => ReactNode;
}

const Row = memo(function Row({ index, node, level, position, siblings, isOpen, isSelected, isActive, rowMenu }: RowProps) {
  const hasChildren = node.children.length > 0;
  const Icon = node.type === 'domain' ? Globe : isOpen ? FolderOpen : Folder;
  const menu = rowMenu?.(node);
  return (
    <div
      role="treeitem"
      data-index={index}
      tabIndex={isActive ? 0 : -1}
      aria-selected={isSelected}
      aria-level={level}
      aria-posinset={position}
      aria-setsize={siblings}
      aria-expanded={hasChildren ? isOpen : undefined}
      aria-label={node.name}
      style={{ paddingInlineStart: `${(level - 1) * 1.125 + 0.125}rem` }}
      className={clsx(
        'group flex h-8 cursor-default items-center gap-1 rounded-[var(--radius-sm)] pe-1 text-sm text-[var(--color-text-primary)] -outline-offset-2 select-none pointer-coarse:h-11',
        isSelected ? 'bg-[var(--color-accent-tint)] font-medium' : 'hover:bg-[var(--color-bg-hover)] active:bg-[var(--color-press)]'
      )}
    >
      {hasChildren ? (
        <button
          type="button"
          data-toggle=""
          tabIndex={-1}
          aria-label={isOpen ? `Collapse ${node.name}` : `Expand ${node.name}`}
          className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)]"
        >
          <ChevronRight className={clsx('size-3.5', isOpen && 'rotate-90')} aria-hidden="true" />
        </button>
      ) : (
        // As wide as the button of a branch, so siblings line up.
        <span className="w-6 shrink-0 pointer-coarse:w-11" />
      )}
      <Icon className={clsx('size-4 shrink-0', isSelected ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-tertiary)]')} aria-hidden="true" />
      <span className="ms-1 min-w-0 flex-1 truncate" title={node.name}>
        {node.name}
      </span>
      {menu && (
        <span
          data-menu=""
          className="invisible group-hover:visible group-focus-within:visible group-focus:visible has-[:popover-open]:visible pointer-coarse:visible"
        >
          <DropdownMenu
            align="end"
            aria-label={`Actions for ${node.name}`}
            trigger={<IconButton variant="ghost" size="xs" icon={<MoreHorizontal aria-hidden="true" />} aria-label={`Actions for ${node.name}`} tabIndex={-1} />}
          >
            {menu}
          </DropdownMenu>
        </span>
      )}
    </div>
  );
});
