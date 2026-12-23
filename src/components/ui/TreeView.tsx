'use client';

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  Building2,
  Users,
  Shield,
  Monitor,
  MoreHorizontal,
  Plus,
  Edit,
  Trash2,
  Move
} from 'lucide-react';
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
  const [isHovered, setIsHovered] = useState(false);

  const { node, level, posInSet, setSize, hasChildren, isExpanded } = row;
  const isSelected = selectedId === node.id;

  const getIcon = () => {
    switch (node.type) {
      case 'domain':
        return <Building2 className="h-4 w-4 text-[var(--color-text-tertiary)]" />;
      case 'builtin':
        return <Folder className="h-4 w-4 text-[var(--color-text-tertiary)]" />;
      case 'container':
        return isExpanded
          ? <FolderOpen className="h-4 w-4 text-[var(--color-text-tertiary)]" />
          : <Folder className="h-4 w-4 text-[var(--color-text-tertiary)]" />;
      case 'ou':
      default:
        return isExpanded
          ? <FolderOpen className="h-4 w-4 text-[var(--color-text-tertiary)]" />
          : <Folder className="h-4 w-4 text-[var(--color-text-tertiary)]" />;
    }
  };

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onRowClick(rowIndex);
    if (hasChildren) {
      onToggle(node.id);
    }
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
        className={`group flex min-h-11 items-center gap-1 py-1.5 px-2 rounded-md cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] sm:min-h-0 ${
          isSelected
            ? 'bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)]'
            : isHovered
              ? 'bg-[var(--color-bg-hover)]'
              : ''
        }`}
        style={{ paddingLeft: `${level * 16 + 8}px` }}
        onClick={handleClick}
        onKeyDown={(e) => onRowKeyDown(e, rowIndex)}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {/* Expand/Collapse Button */}
        {hasChildren ? (
          <button
            type="button"
            onClick={handleToggle}
            aria-label={isExpanded ? 'Collapse' : 'Expand'}
            tabIndex={-1}
            className="inline-flex min-h-11 min-w-11 items-center justify-center p-0.5 rounded hover:bg-[var(--color-border-secondary)] sm:min-h-0 sm:min-w-0"
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4 text-[var(--color-text-tertiary)]" />
            ) : (
              <ChevronRight className="h-4 w-4 text-[var(--color-text-tertiary)]" />
            )}
          </button>
        ) : (
          // As wide as the button of a branch, so siblings line up.
          <span className="w-5 flex-none max-sm:w-11 pointer-coarse:w-11" />
        )}

        {/* Node Icon */}
        <span className="flex-shrink-0">{getIcon()}</span>

        {/* Node Name */}
        <span className="text-sm truncate flex-1">{node.name}</span>

        {/* Counts */}
        {showCounts && node.counts && (
          <div className="flex items-center gap-2 text-xs text-[var(--color-text-tertiary)] ms-auto me-2">
            {node.counts.users !== undefined && (
              <span className="flex items-center gap-0.5">
                <Users className="h-3 w-3" />
                {node.counts.users}
              </span>
            )}
            {node.counts.groups !== undefined && (
              <span className="flex items-center gap-0.5">
                <Shield className="h-3 w-3" />
                {node.counts.groups}
              </span>
            )}
            {node.counts.computers !== undefined && (
              <span className="flex items-center gap-0.5">
                <Monitor className="h-3 w-3" />
                {node.counts.computers}
              </span>
            )}
          </div>
        )}

        {/* Context Menu */}
        {showContextMenu && node.type === 'ou' && (
          <div
            className="relative opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 lg:group-focus-within:opacity-100"
            onClick={(e) => e.stopPropagation()}
          >
            <DropdownMenu
              align="end"
              aria-label={`Actions for ${node.name}`}
              trigger={
                <button
                  type="button"
                  aria-label={`Actions for ${node.name}`}
                  tabIndex={-1}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-[var(--color-bg-hover)] sm:min-h-0 sm:min-w-0 sm:p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] focus:opacity-100"
                >
                  <MoreHorizontal className="h-4 w-4 text-[var(--color-text-tertiary)]" />
                </button>
              }
            >
              {!readOnly && (
                <DropdownMenuItem
                  icon={<Plus className="h-4 w-4" />}
                  onSelect={() => handleContextAction('create')}
                >
                  Create OU
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                icon={<Edit className="h-4 w-4" />}
                onSelect={() => handleContextAction('edit')}
              >
                Properties
              </DropdownMenuItem>
              {!readOnly && (
                <>
                  <DropdownMenuItem
                    icon={<Move className="h-4 w-4" />}
                    onSelect={() => handleContextAction('move')}
                  >
                    Move
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="danger"
                    icon={<Trash2 className="h-4 w-4" />}
                    onSelect={() => handleContextAction('delete')}
                  >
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
    if (!row) return;

    switch (e.key) {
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
      className="py-2 list-none m-0 p-0"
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
