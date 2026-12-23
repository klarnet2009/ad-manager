'use client';

import { useState, useId, useRef, useMemo, useEffect, useCallback } from 'react';
import { Folder, FolderTree, ChevronDown, ChevronRight, Check } from 'lucide-react';

interface OU {
    dn: string;
    name: string;
    description?: string;
}

interface OUTreeNode {
    dn: string;
    name: string;
    children: OUTreeNode[];
    depth: number;
}

interface OUTreeDropdownProps {
    ous: OU[];
    value: string;
    onChange: (dn: string) => void;
    placeholder?: string;
}

/**
 * Flattened tree row representation, used for keyboard navigation and roving
 * tabindex bookkeeping. Generated once per render from `tree` + `expandedNodes`.
 *
 * Synthetic rows (e.g. the "clear selection" entry at the top) use `null` as
 * their node and an empty dn ("") as their value.
 */
interface FlatRow {
    node: OUTreeNode | null;
    dn: string;
    name: string;
    level: number;
    parentDn: string | null;
    posInSet: number;
    setSize: number;
    hasChildren: boolean;
    isExpanded: boolean;
}

function flattenVisible(
    nodes: OUTreeNode[],
    expandedNodes: Set<string>,
    level: number,
    parentDn: string | null,
    out: FlatRow[]
) {
    const setSize = nodes.length;
    nodes.forEach((node, index) => {
        const hasChildren = node.children.length > 0;
        const isExpanded = hasChildren && expandedNodes.has(node.dn);
        out.push({
            node,
            dn: node.dn,
            name: node.name,
            level,
            parentDn,
            posInSet: index + 1,
            setSize,
            hasChildren,
            isExpanded,
        });
        if (isExpanded) {
            flattenVisible(node.children, expandedNodes, level + 1, node.dn, out);
        }
    });
}

export default function OUTreeDropdown({ ous, value, onChange, placeholder = 'All Organizational units' }: OUTreeDropdownProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
    const panelRef = useRef<HTMLDivElement>(null);
    const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
    // Whether the next focusedIndex change should programmatically move DOM
    // focus. Only true after a user-driven interaction (open or key nav) so we
    // don't hijack focus on mount.
    const shouldFocusRef = useRef(false);

    // Stable unique id used for both the popover element id and the CSS
    // anchor name shared between the trigger and the panel.
    const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
    const panelId = `ou-dd-panel-${uid}`;
    const anchorName = `--ou-dd-${uid}`;

    // Build tree from flat OU list based on DN hierarchy
    const tree = useMemo<OUTreeNode[]>(() => {
        // Sort by DN length (shorter = higher level)
        const sorted = [...ous].sort((a, b) => {
            const aDepth = (a.dn.match(/OU=/gi) || []).length;
            const bDepth = (b.dn.match(/OU=/gi) || []).length;
            return aDepth - bDepth;
        });

        const nodeMap = new Map<string, OUTreeNode>();
        const roots: OUTreeNode[] = [];

        sorted.forEach(ou => {
            const depth = (ou.dn.match(/OU=/gi) || []).length;
            const node: OUTreeNode = {
                dn: ou.dn,
                name: ou.name,
                children: [],
                depth,
            };
            nodeMap.set(ou.dn, node);

            // Find parent by checking if any existing node's DN is at the end of this DN
            let foundParent = false;
            for (const [parentDn, parentNode] of nodeMap) {
                if (parentDn !== ou.dn && ou.dn.endsWith(',' + parentDn)) {
                    // Check if this is the direct parent (1 level up)
                    const parentDepth = (parentDn.match(/OU=/gi) || []).length;
                    if (depth === parentDepth + 1) {
                        parentNode.children.push(node);
                        foundParent = true;
                        break;
                    }
                }
            }

            if (!foundParent) {
                roots.push(node);
            }
        });

        // Sort children alphabetically
        const sortChildren = (nodes: OUTreeNode[]) => {
            nodes.sort((a, b) => a.name.localeCompare(b.name));
            nodes.forEach(n => sortChildren(n.children));
        };
        sortChildren(roots);

        return roots;
    }, [ous]);

    // Flatten visible rows. Index 0 is always the synthetic "clear selection"
    // entry so it participates in roving tabindex and arrow-key navigation.
    const visibleRows = useMemo<FlatRow[]>(() => {
        const out: FlatRow[] = [];
        // Synthetic "clear selection" row at level 0, sized as the top of the set.
        out.push({
            node: null,
            dn: '',
            name: placeholder,
            level: 0,
            parentDn: null,
            posInSet: 1,
            setSize: tree.length + 1,
            hasChildren: false,
            isExpanded: false,
        });
        // Real tree nodes follow. We give roots a setSize that includes the
        // clear-selection row so a11y announcements stay coherent.
        const realRoots: FlatRow[] = [];
        flattenVisible(tree, expandedNodes, 0, null, realRoots);
        // Re-base posInSet for roots to start at 2 (after clear), and inflate
        // their setSize to include the clear row. Children rows are untouched.
        const augmented = realRoots.map((row) => {
            if (row.level === 0) {
                return {
                    ...row,
                    posInSet: row.posInSet + 1,
                    setSize: row.setSize + 1,
                };
            }
            return row;
        });
        return [...out, ...augmented];
    }, [tree, expandedNodes, placeholder]);

    // Roving tabindex focus tracking.
    const [focusedIndex, setFocusedIndex] = useState(0);

    // Keep focusedIndex valid as visible rows change.
    useEffect(() => {
        if (visibleRows.length === 0) {
            setFocusedIndex(0);
            return;
        }
        if (focusedIndex >= visibleRows.length) {
            setFocusedIndex(Math.max(0, visibleRows.length - 1));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visibleRows.length]);

    // On popover open: focus the selected row (or the clear-selection row if
    // no selection). Listens for the popover's `toggle` event via onToggle.
    useEffect(() => {
        if (!isOpen) {
            shouldFocusRef.current = false;
            return;
        }
        // Find the row matching the current selection.
        const selectedIdx = value
            ? visibleRows.findIndex((r) => r.dn === value)
            : 0;
        const idx = selectedIdx >= 0 ? selectedIdx : 0;
        shouldFocusRef.current = true;
        setFocusedIndex(idx);
        // Defer focus call to next microtask so the popover has rendered.
        queueMicrotask(() => {
            const el = itemRefs.current[idx];
            if (el) el.focus();
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    // Move DOM focus when focusedIndex changes after user interaction.
    useEffect(() => {
        if (!shouldFocusRef.current) return;
        const el = itemRefs.current[focusedIndex];
        if (el) el.focus();
    }, [focusedIndex]);

    const toggleExpand = useCallback((dn: string) => {
        setExpandedNodes(prev => {
            const next = new Set(prev);
            if (next.has(dn)) {
                next.delete(dn);
            } else {
                next.add(dn);
            }
            return next;
        });
    }, []);

    const expandNode = useCallback((dn: string) => {
        setExpandedNodes(prev => {
            if (prev.has(dn)) return prev;
            const next = new Set(prev);
            next.add(dn);
            return next;
        });
    }, []);

    const collapseNode = useCallback((dn: string) => {
        setExpandedNodes(prev => {
            if (!prev.has(dn)) return prev;
            const next = new Set(prev);
            next.delete(dn);
            return next;
        });
    }, []);

    const handleSelect = useCallback((dn: string) => {
        onChange(dn);
        // Native popover: close via the top-layer API. The `toggle` event
        // listener keeps the chevron rotation state (`isOpen`) in sync.
        panelRef.current?.hidePopover();
    }, [onChange]);

    const moveFocus = useCallback((index: number) => {
        shouldFocusRef.current = true;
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
                        expandNode(row.dn);
                    } else if (index < visibleRows.length - 1) {
                        moveFocus(index + 1);
                    }
                }
                break;
            }
            case 'ArrowLeft': {
                e.preventDefault();
                if (row.hasChildren && row.isExpanded) {
                    collapseNode(row.dn);
                } else if (row.parentDn) {
                    const parentIdx = visibleRows.findIndex((r) => r.dn === row.parentDn);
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
                handleSelect(row.dn);
                break;
            }
            case ' ': {
                e.preventDefault();
                if (row.hasChildren) {
                    toggleExpand(row.dn);
                } else {
                    handleSelect(row.dn);
                }
                break;
            }
            default:
                break;
        }
    }, [visibleRows, moveFocus, expandNode, collapseNode, handleSelect, toggleExpand]);

    const handleRowClick = useCallback((index: number, dn: string) => {
        setFocusedIndex(index);
        handleSelect(dn);
    }, [handleSelect]);

    const selectedOU = ous.find(ou => ou.dn === value);

    // Resize ref array so old refs don't linger.
    useEffect(() => {
        itemRefs.current.length = visibleRows.length;
    }, [visibleRows.length]);

    return (
        <div className="relative w-full">
            {/* Trigger Button — anchors the popover via CSS anchor positioning */}
            <button
                type="button"
                popoverTarget={panelId}
                aria-haspopup="tree"
                aria-expanded={isOpen}
                aria-controls={panelId}
                style={{ anchorName } as React.CSSProperties}
                className="flex min-h-11 w-full items-center gap-2 h-[var(--control-h)] rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-primary)] px-3 text-left transition-colors hover:border-[var(--color-border-control-hover)] focus-visible:border-[var(--color-border-focus)] focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-none sm:min-h-0"
            >
                <FolderTree className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                <span className="flex-1 truncate text-base text-[var(--color-text-primary)] sm:text-sm">
                    {selectedOU?.name || placeholder}
                </span>
                <ChevronDown className={`h-4 w-4 text-[var(--color-text-tertiary)] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Dropdown — native popover renders in the top layer (escapes
                overflow:hidden clipping) with native light-dismiss. Positioned
                relative to the trigger via CSS anchor positioning. */}
            <div
                ref={panelRef}
                id={panelId}
                popover="auto"
                role="tree"
                aria-label="Organizational units"
                onToggle={(e) => setIsOpen(e.newState === 'open')}
                style={{
                    positionAnchor: anchorName,
                    insetBlockStart: 'anchor(end)',
                    insetInlineStart: 'anchor(start)',
                    insetInlineEnd: 'auto',
                    minInlineSize: 'anchor-size(width)',
                    positionTryFallbacks: 'flip-block',
                } as React.CSSProperties}
                className="anchored-popover z-[var(--z-popover)] max-h-80 w-fit overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)] bg-[var(--color-bg-raised)] p-1 shadow-[var(--shadow-lg)]"
            >
                {visibleRows.map((row, index) => {
                    const isClearRow = row.node === null;
                    const isSelected = row.dn === value;
                    const isFocused = index === focusedIndex;
                    const indent = isClearRow ? 0 : row.level * 16;

                    return (
                        <div
                            key={isClearRow ? '__clear__' : row.dn}
                            ref={(el) => { itemRefs.current[index] = el; }}
                            role="treeitem"
                            tabIndex={isFocused ? 0 : -1}
                            aria-selected={isSelected}
                            aria-level={row.level + 1}
                            aria-posinset={row.posInSet}
                            aria-setsize={row.setSize}
                            {...(row.hasChildren ? { 'aria-expanded': row.isExpanded } : {})}
                            onClick={(e) => {
                                e.stopPropagation();
                                handleRowClick(index, row.dn);
                            }}
                            onKeyDown={(e) => handleRowKeyDown(e, index)}
                            className={`flex min-h-11 cursor-pointer items-center gap-1 px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] sm:min-h-0 ${
                                isClearRow ? 'border-b border-[var(--color-border-primary)]' : 'rounded'
                            } ${
                                isSelected
                                    ? 'bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)]'
                                    : 'text-[var(--color-text-primary)] hover:bg-[var(--color-nav-hover)]'
                            }`}
                            style={{ paddingLeft: `${8 + indent}px` }}
                        >
                            {row.hasChildren ? (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setFocusedIndex(index);
                                        toggleExpand(row.dn);
                                    }}
                                    aria-label={row.isExpanded ? 'Collapse' : 'Expand'}
                                    tabIndex={-1}
                                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-[var(--color-border-secondary)] sm:min-h-0 sm:min-w-0 sm:p-0.5"
                                >
                                    {row.isExpanded ? (
                                        <ChevronDown className="h-3.5 w-3.5 text-[var(--color-text-secondary)]" />
                                    ) : (
                                        <ChevronRight className="h-3.5 w-3.5 text-[var(--color-text-secondary)]" />
                                    )}
                                </button>
                            ) : (
                                <span className="w-4.5 flex-none max-sm:w-11 pointer-coarse:w-11" aria-hidden="true" />
                            )}
                            <Folder className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                            <span className="text-sm truncate flex-1">{row.name}</span>
                            {isSelected && <Check className="h-4 w-4 text-[var(--color-tint-primary-text)] flex-shrink-0" />}
                        </div>
                    );
                })}

                {ous.length === 0 && (
                    <div className="px-3 py-4 text-center text-sm text-[var(--color-text-tertiary)]">
                        No organizational units found
                    </div>
                )}
            </div>
        </div>
    );
}
