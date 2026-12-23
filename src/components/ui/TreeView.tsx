'use client';

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { clsx } from 'clsx';
import { ChevronRight, Folder, FolderInput, FolderOpen, FolderPlus, Globe, Info, MoreHorizontal, Trash2 } from 'lucide-react';
import { IconButton } from './Button';
import DropdownMenu, { DropdownMenuItem, DropdownMenuSeparator } from './DropdownMenu';

export interface TreeNode {
  id: string;
  name: string;
  type: 'domain' | 'ou' | 'container' | 'builtin';
  children?: TreeNode[];
  hasChildren?: boolean;
  data?: any;
  counts?: {
    users?: number;
    groups?: number;
    computers?: number;
  };
}

interface TreeViewProps {
  data: TreeNode[];
  selectedId?: string;
  onSelect?: (node: TreeNode) => void;
  onExpand?: (node: TreeNode) => void;
  onContextMenu?: (node: TreeNode, action: string) => void;
  expandedIds?: Set<string>;
  onExpandedChange?: (ids: Set<string>) => void;
  showCounts?: boolean;
  showContextMenu?: boolean;
  /**
   * When true, mutation actions (Create / Move / Delete) are hidden from the
   * context menu. Only the read-only "Properties" item remains. Defaults to
   * `false` to preserve existing callers.
   */
  readOnly?: boolean;
  /**
   * Accessible label for the tree (announced by screen readers). Defaults to
   * "Organizational units".
   */
  ariaLabel?: string;
}

/**
 * Flattened tree row representation, used for keyboard navigation and roving
 * tabindex bookkeeping. Generated once per render from `data` + `expandedIds`.
 */
interface FlatRow {
  node: TreeNode;
  level: number;
  parentId: string | null;
  posInSet: number;
  setSize: number;
  hasChildren: boolean;
  isExpanded: boolean;
}

function flattenVisible(
  nodes: TreeNode[],
  expandedIds: Set<string>,
  level: number,
  parentId: string | null,
  out: FlatRow[]
) {
  const setSize = nodes.length;
  nodes.forEach((node, index) => {
    const hasChildren = !!(node.children && node.children.length > 0);
    const isExpanded = hasChildren && expandedIds.has(node.id);
    out.push({
      node,
      level,
      parentId,
      posInSet: index + 1,
      setSize,
      hasChildren,
      isExpanded,
    });
    if (isExpanded) {
      flattenVisible(node.children!, expandedIds, level + 1, node.id, out);
    }
  });
}

interface TreeNodeItemProps {
  row: FlatRow;
  rowIndex: number;
  selectedId?: string;
  isFocused: boolean;
  itemRef: (el: HTMLDivElement | null) => void;
  onSelect?: (node: TreeNode) => void;
  onToggle: (id: string) => void;
  onContextMenu?: (node: TreeNode, action: string) => void;
  onRowClick: (index: number) => void;
  onRowKeyDown: (e: React.KeyboardEvent, index: number) => void;
  showCounts?: boolean;
  showContextMenu?: boolean;
  readOnly?: boolean;
}

function TreeNodeItem({
  row,
  rowIndex,
  selectedId,
  isFocused,
  itemRef,
  onSelect,
  onToggle,
  onContextMenu,
  onRowClick,
  onRowKeyDown,
  showCounts = true,
  showContextMenu = true,
  readOnly = false,
}: TreeNodeItemProps) {
  const { node, level, posInSet, setSize, hasChildren, isExpanded } = row;
  const isSelected = selectedId === node.id;

  const Icon = node.type === 'domain' ? Globe : isExpanded ? FolderOpen : Folder;
  const counts = node.counts && [node.counts.users, node.counts.groups, node.counts.computers].filter((n) => n !== undefined);

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRowClick(rowIndex);
    // Choosing an open branch leaves it open; only the arrow closes it.
    if (hasChildren && !isExpanded) onToggle(node.id);
    onSelect?.(node);
  };

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRowClick(rowIndex);
    onToggle(node.id);
  };

  const handleContextAction = (action: string) => {
    onContextMenu?.(node, action);
  };

  return (
    <li role="none" className="list-none">
      <div
        ref={itemRef}
        role="treeitem"
        tabIndex={isFocused ? 0 : -1}
        aria-selected={isSelected}
        aria-level={level + 1}
        aria-posinset={posInSet}
        aria-setsize={setSize}
        {...(hasChildren ? { 'aria-expanded': isExpanded } : {})}
        className={clsx(
          'group flex h-8 cursor-default items-center gap-1 rounded-[var(--radius-sm)] pe-1 text-sm select-none -outline-offset-2 pointer-coarse:h-11',
          isSelected
            ? 'bg-[var(--color-accent-tint)] font-medium text-[var(--color-text-primary)]'
            : 'text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] active:bg-[var(--color-press)]'
        )}
        style={{ paddingInlineStart: `${level * 1.125 + 0.25}rem` }}
        onClick={handleClick}
        onKeyDown={(e) => onRowKeyDown(e, rowIndex)}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={handleToggle}
            aria-label={isExpanded ? 'Collapse' : 'Expand'}
            tabIndex={-1}
            className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)]"
          >
            <ChevronRight className={clsx('size-3.5', isExpanded && 'rotate-90')} aria-hidden="true" />
          </button>
        ) : (
          // As wide as the button of a branch, so siblings line up.
          <span className="w-6 shrink-0 pointer-coarse:w-11" />
        )}

        <Icon
          className={clsx('size-4 shrink-0', isSelected ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-tertiary)]')}
          aria-hidden="true"
        />
        <span className="ms-1 min-w-0 flex-1 truncate">{node.name}</span>

        {showCounts && counts && counts.length > 0 && (
          <span
            className="px-1 text-xs font-normal tabular-nums text-[var(--color-text-tertiary)]"
            title={`${node.counts?.users ?? 0} users, ${node.counts?.groups ?? 0} groups, ${node.counts?.computers ?? 0} computers`}
          >
            {counts.reduce((sum, n) => sum + n, 0)}
          </span>
        )}

        {showContextMenu && node.type === 'ou' && (
          <div
            className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 group-focus:opacity-100 has-[:popover-open]:opacity-100 pointer-coarse:opacity-100"
            onClick={(e) => e.stopPropagation()}
          >
            <DropdownMenu
              align="end"
              aria-label={`Actions for ${node.name}`}
              trigger={
                <IconButton variant="ghost" size="xs" icon={<MoreHorizontal aria-hidden="true" />} aria-label={`Actions for ${node.name}`} tabIndex={-1} />
              }
            >
              {!readOnly && (
                <DropdownMenuItem icon={<FolderPlus className="h-4 w-4" />} onSelect={() => handleContextAction('create')}>
                  Create OU
                </DropdownMenuItem>
              )}
              <DropdownMenuItem icon={<Info className="h-4 w-4" />} onSelect={() => handleContextAction('edit')}>
                Properties
              </DropdownMenuItem>
              {!readOnly && (
                <>
                  <DropdownMenuItem icon={<FolderInput className="h-4 w-4" />} onSelect={() => handleContextAction('move')}>
                    Move
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="danger" icon={<Trash2 className="h-4 w-4" />} onSelect={() => handleContextAction('delete')}>
                    Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenu>
          </div>
        )}
      </div>
    </li>
  );
}

export default function TreeView({
  data,
  selectedId,
  onSelect,
  onExpand,
  onContextMenu,
  expandedIds: controlledExpandedIds,
  onExpandedChange,
  showCounts = true,
  showContextMenu = true,
  readOnly = false,
  ariaLabel = 'Organizational units',
}: TreeViewProps) {
  const [internalExpandedIds, setInternalExpandedIds] = useState<Set<string>>(new Set(['root']));

  const expandedIds = controlledExpandedIds ?? internalExpandedIds;
  const setExpandedIds = onExpandedChange ?? setInternalExpandedIds;

  // Flatten visible rows for keyboard navigation + roving tabindex.
  const visibleRows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];
    flattenVisible(data, expandedIds, 0, null, out);
    return out;
  }, [data, expandedIds]);

  // Roving tabindex focus tracking. Defaults to the selected row, or 0.
  const [focusedIndex, setFocusedIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  // Tracks whether focus changes should actually move DOM focus (only after
  // user interaction). Prevents stealing focus on initial mount.
  const shouldFocusRef = useRef(false);

  // Keep focusedIndex valid as the visible row set changes (collapse/expand,
  // data refresh). Snap it to the selected row when possible.
  useEffect(() => {
    if (visibleRows.length === 0) {
      setFocusedIndex(0);
      return;
    }
    if (selectedId) {
      const idx = visibleRows.findIndex((r) => r.node.id === selectedId);
      if (idx >= 0) {
        setFocusedIndex((prev) => (prev === idx ? prev : idx));
        return;
      }
    }
    if (focusedIndex >= visibleRows.length) {
      setFocusedIndex(Math.max(0, visibleRows.length - 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleRows.length, selectedId]);

  // Move DOM focus to the currently focused row, but only after a user
  // interaction so we don't hijack focus on mount.
  useEffect(() => {
    if (!shouldFocusRef.current) return;
    const el = itemRefs.current[focusedIndex];
    if (el) el.focus();
  }, [focusedIndex]);

  const findNode = useCallback((id: string): TreeNode | undefined => {
    const walk = (nodes: TreeNode[]): TreeNode | undefined => {
      for (const node of nodes) {
        if (node.id === id) return node;
        if (node.children) {
          const found = walk(node.children);
          if (found) return found;
        }
      }
      return undefined;
    };
    return walk(data);
  }, [data]);

  const handleToggle = useCallback((id: string) => {
    const newExpanded = new Set(expandedIds);
    if (newExpanded.has(id)) {
      newExpanded.delete(id);
    } else {
      newExpanded.add(id);
      const node = findNode(id);
      if (node) onExpand?.(node);
    }
    setExpandedIds(newExpanded);
  }, [expandedIds, setExpandedIds, findNode, onExpand]);

  const expandNode = useCallback((id: string) => {
    if (expandedIds.has(id)) return;
    const newExpanded = new Set(expandedIds);
    newExpanded.add(id);
    const node = findNode(id);
    if (node) onExpand?.(node);
    setExpandedIds(newExpanded);
  }, [expandedIds, setExpandedIds, findNode, onExpand]);

  const collapseNode = useCallback((id: string) => {
    if (!expandedIds.has(id)) return;
    const newExpanded = new Set(expandedIds);
    newExpanded.delete(id);
    setExpandedIds(newExpanded);
  }, [expandedIds, setExpandedIds]);

  const moveFocus = useCallback((index: number) => {
    shouldFocusRef.current = true;
    setFocusedIndex(index);
  }, []);

  const handleRowClick = useCallback((index: number) => {
    // Mouse click on row: update roving tabindex but don't force-steal focus
    // — the click already places focus, the next keyboard nav starts here.
    setFocusedIndex(index);
  }, []);

  const handleRowKeyDown = useCallback((e: React.KeyboardEvent, index: number) => {
    const row = visibleRows[index];
    // Keys of the menu inside a row belong to the menu.
    if (!row || e.target !== e.currentTarget) return;

    switch (e.key) {
      case 'F10':
      case 'ContextMenu': {
        const menu = e.currentTarget.querySelector<HTMLElement>('[aria-haspopup="menu"]');
        if (!menu || (e.key === 'F10' && !e.shiftKey)) break;
        e.preventDefault();
        menu.click();
        break;
      }
      case 'ArrowDown': {
        e.preventDefault();
        if (index < visibleRows.length - 1) moveFocus(index + 1);
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        if (index > 0) moveFocus(index - 1);
        break;
      }
      case 'ArrowRight': {
        e.preventDefault();
        if (row.hasChildren) {
          if (!row.isExpanded) {
            expandNode(row.node.id);
          } else {
            // Focus first child (which is the next visible row).
            if (index < visibleRows.length - 1) moveFocus(index + 1);
          }
        }
        break;
      }
      case 'ArrowLeft': {
        e.preventDefault();
        if (row.hasChildren && row.isExpanded) {
          collapseNode(row.node.id);
        } else if (row.parentId) {
          const parentIdx = visibleRows.findIndex((r) => r.node.id === row.parentId);
          if (parentIdx >= 0) moveFocus(parentIdx);
        }
        break;
      }
      case 'Home': {
        e.preventDefault();
        if (visibleRows.length > 0) moveFocus(0);
        break;
      }
      case 'End': {
        e.preventDefault();
        if (visibleRows.length > 0) moveFocus(visibleRows.length - 1);
        break;
      }
      case 'Enter': {
        e.preventDefault();
        onSelect?.(row.node);
        break;
      }
      case ' ': {
        e.preventDefault();
        if (row.hasChildren) handleToggle(row.node.id);
        onSelect?.(row.node);
        break;
      }
      default:
        break;
    }
  }, [visibleRows, moveFocus, expandNode, collapseNode, handleToggle, onSelect]);

  // Resize ref array to match visible rows so old refs don't linger.
  useEffect(() => {
    itemRefs.current.length = visibleRows.length;
  }, [visibleRows.length]);

  return (
    <ul
      role="tree"
      aria-label={ariaLabel}
      className="m-0 list-none space-y-px p-0"
    >
      {visibleRows.map((row, index) => (
        <TreeNodeItem
          key={row.node.id}
          row={row}
          rowIndex={index}
          selectedId={selectedId}
          isFocused={index === focusedIndex}
          itemRef={(el) => { itemRefs.current[index] = el; }}
          onSelect={onSelect}
          onToggle={handleToggle}
          onContextMenu={onContextMenu}
          onRowClick={handleRowClick}
          onRowKeyDown={handleRowKeyDown}
          showCounts={showCounts}
          showContextMenu={showContextMenu}
          readOnly={readOnly}
        />
      ))}
    </ul>
  );
}
