'use client';

import { useState, useEffect, useMemo, ChangeEvent, useRef } from 'react';
import { Folder, Check, ChevronDown, ChevronRight } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import Select from '../ui/Select';
import { csrfFetch } from '@/lib/utils/csrf-client';


interface ExistingGPOLink {
  targetDN: string;
  targetType?: 'domain' | 'ou' | 'unknown';
  enabled: boolean;
  enforced: boolean;
  order: number;
}

interface GPO {
  id: string;
  name: string;
  distinguishedName: string;
  description?: string;
  gpoLinks?: ExistingGPOLink[] | null;
}

interface OU {
  dn: string;
  name: string;
}

interface GPOLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  gpo: GPO | null;
  onSave: (linkData: { targetDN: string; enabled: boolean; enforced: boolean; order?: number }) => void;
}

interface OUTreeNode {
  dn: string;
  name: string;
  children: OUTreeNode[];
  depth: number;
}

function normalizeDn(value: string): string {
  return value.trim().toLowerCase();
}

interface FlatOUItem {
  node: OUTreeNode;
  level: number;
  posInSet: number;
  setSize: number;
  hasChildren: boolean;
  isExpanded: boolean;
  parentId: string | null;
}

function flattenVisibleOUs(
  nodes: OUTreeNode[],
  expanded: Set<string>,
  level: number,
  parentId: string | null,
  out: FlatOUItem[]
) {
  const setSize = nodes.length;
  nodes.forEach((node, index) => {
    const hasChildren = node.children.length > 0;
    const isExpanded = hasChildren && expanded.has(node.dn);
    out.push({
      node,
      level,
      posInSet: index + 1,
      setSize,
      hasChildren,
      isExpanded,
      parentId,
    });
    if (isExpanded) {
      flattenVisibleOUs(node.children, expanded, level + 1, node.dn, out);
    }
  });
}

export default function GPOLinkModal({ isOpen, onClose, gpo, onSave }: GPOLinkModalProps) {
  const [ous, setOus] = useState<OU[]>([]);
  const [selectedOU, setSelectedOU] = useState<string>('');
  const [enabled, setEnabled] = useState(true);
  const [enforced, setEnforced] = useState(false);
  // Undefined puts a new link last, so it does not override the policies already on the OU.
  const [linkOrder, setLinkOrder] = useState<number | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const [ouState, setOuState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);
  const selectedNodeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      // Reset here, not after saving: a failed save keeps the person's choices.
      setSelectedOU('');
      setEnabled(true);
      setEnforced(false);
      setLinkOrder(undefined);
      setExpandedNodes(new Set());
      setHasInitializedSelection(false);
      loadOUs();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || hasInitializedSelection || ous.length === 0) {
      return;
    }

    const linkedOUs = (gpo?.gpoLinks || [])
      .filter(link => ous.some(ou => normalizeDn(ou.dn) === normalizeDn(link.targetDN)))
      .sort((a, b) => a.order - b.order);

    const expandedAncestors = new Set<string>();
    for (const link of linkedOUs) {
      for (const ancestor of getAncestorDns(link.targetDN, ous)) {
        expandedAncestors.add(ancestor);
      }
    }

    if (expandedAncestors.size > 0) {
      setExpandedNodes(expandedAncestors);
    }

    const initialLink = linkedOUs[0];

    if (!initialLink) {
      setHasInitializedSelection(true);
      return;
    }

    const matchingOU = ous.find(ou => normalizeDn(ou.dn) === normalizeDn(initialLink.targetDN));
    if (!matchingOU) {
      setHasInitializedSelection(true);
      return;
    }

    selectOU(matchingOU.dn);
    setHasInitializedSelection(true);
  }, [isOpen, hasInitializedSelection, ous, gpo]);

  useEffect(() => {
    if (!isOpen || !selectedOU || !selectedNodeRef.current) {
      return;
    }

    selectedNodeRef.current.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [isOpen, selectedOU, expandedNodes]);

  /** Show the state of the existing link on this OU, or the defaults of a new one. */
  function selectOU(dn: string) {
    const link = gpo?.gpoLinks?.find(l => normalizeDn(l.targetDN) === normalizeDn(dn));
    setSelectedOU(dn);
    setEnabled(link?.enabled ?? true);
    setEnforced(link?.enforced ?? false);
    setLinkOrder(link?.order);
  }

  async function loadOUs() {
    setOuState('loading');
    try {
      const response = await csrfFetch('/api/ous');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      setOus(data.items || []);
      setOuState('ready');
    } catch (error) {
      console.error('Failed to load OUs:', error);
      setOuState('error');
    }
  }

  function getAncestorDns(dn: string, availableOUs: OU[]): string[] {
    const knownDns = new Map(availableOUs.map(ou => [normalizeDn(ou.dn), ou.dn]));
    const parts = dn.split(',');
    const ancestors: string[] = [];

    for (let index = 1; index < parts.length; index++) {
      const candidate = parts.slice(index).join(',');
      const matchedDn = knownDns.get(normalizeDn(candidate));
      if (candidate.toUpperCase().startsWith('OU=') && matchedDn) {
        ancestors.push(matchedDn);
      }
    }

    return ancestors;
  }

  const buildTree = (flatOUs: OU[]): OUTreeNode[] => {
    const sorted = [...flatOUs].sort((a, b) => {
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
        depth
      };
      nodeMap.set(ou.dn, node);

      let foundParent = false;
      for (const [parentDn, parentNode] of nodeMap) {
        if (parentDn !== ou.dn && ou.dn.endsWith(',' + parentDn)) {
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

    const sortChildren = (nodes: OUTreeNode[]) => {
      nodes.sort((a, b) => a.name.localeCompare(b.name));
      nodes.forEach(n => sortChildren(n.children));
    };
    sortChildren(roots);

    return roots;
  };

  const toggleExpand = (dn: string) => {
    setExpandedNodes(prev => {
      const next = new Set(prev);
      if (next.has(dn)) {
        next.delete(dn);
      } else {
        next.add(dn);
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!selectedOU) return;
    
    setIsLoading(true);
    try {
      await onSave({
        targetDN: selectedOU,
        enabled,
        enforced,
        order: linkOrder
      });
    } finally {
      setIsLoading(false);
    }
  };

  const tree = useMemo(() => buildTree(ous), [ous]);
  const visibleRows = useMemo<FlatOUItem[]>(() => {
    const out: FlatOUItem[] = [];
    flattenVisibleOUs(tree, expandedNodes, 0, null, out);
    return out;
  }, [tree, expandedNodes]);

  const [focusedIndex, setFocusedIndex] = useState(0);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const shouldFocusRef = useRef(false);

  useEffect(() => {
    if (visibleRows.length === 0) {
      setFocusedIndex(0);
      return;
    }
    if (selectedOU) {
      const idx = visibleRows.findIndex(r => normalizeDn(r.node.dn) === normalizeDn(selectedOU));
      if (idx >= 0) {
        setFocusedIndex(idx);
        return;
      }
    }
    setFocusedIndex((curr) => (curr >= visibleRows.length ? Math.max(0, visibleRows.length - 1) : curr));
  }, [visibleRows, selectedOU]);


  useEffect(() => {
    if (!shouldFocusRef.current) return;
    const el = rowRefs.current[focusedIndex];
    if (el) el.focus();
  }, [focusedIndex]);

  const moveFocus = (index: number) => {
    shouldFocusRef.current = true;
    setFocusedIndex(index);
  };

  const maxOrderOption = Math.max(5, linkOrder ?? 0);
  const linkedOUDns = useMemo(() => new Set(
    (gpo?.gpoLinks || [])
      .map(link => normalizeDn(link.targetDN))
      .filter(targetDn => ous.some(ou => normalizeDn(ou.dn) === targetDn))
  ), [gpo?.gpoLinks, ous]);

  const handleRowKeyDown = (e: React.KeyboardEvent, index: number, row: FlatOUItem) => {
    const { node, hasChildren, isExpanded, parentId } = row;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (index < visibleRows.length - 1) moveFocus(index + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (index > 0) moveFocus(index - 1);
        break;
      case 'Home':
        e.preventDefault();
        moveFocus(0);
        break;
      case 'End':
        e.preventDefault();
        moveFocus(visibleRows.length - 1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (hasChildren && !isExpanded) {
          toggleExpand(node.dn);
        } else if (index < visibleRows.length - 1) {
          moveFocus(index + 1);
        }
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (hasChildren && isExpanded) {
          toggleExpand(node.dn);
        } else if (parentId) {
          const parentIdx = visibleRows.findIndex(r => r.node.dn === parentId);
          if (parentIdx >= 0) moveFocus(parentIdx);
        }
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        selectOU(node.dn);
        break;
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Link GPO to OU"
      description={`Link "${gpo?.name}" to an organizational unit`}
      size="md"
      isLoading={isLoading}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={!selectedOU}
            isLoading={isLoading}
          >
            Link GPO
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-[var(--color-text-primary)] mb-1">
            Organizational unit
          </label>
          <div
            role="tree"
            aria-label="Organizational units"
            className="max-h-64 overflow-y-auto rounded-lg border border-[var(--color-border-primary)]"
          >
            <div className="py-1">
              {visibleRows.map((row, index) => {
                const { node, level, posInSet, setSize, hasChildren, isExpanded } = row;
                const isSelected = normalizeDn(node.dn) === normalizeDn(selectedOU);
                const isLinked = linkedOUDns.has(normalizeDn(node.dn));
                const isFocused = focusedIndex === index;
                const indent = level * 16;

                return (
                  <div
                    key={node.dn}
                    ref={(el) => {
                      rowRefs.current[index] = el;
                      if (isSelected) selectedNodeRef.current = el;
                    }}
                    role="treeitem"
                    tabIndex={isFocused ? 0 : -1}
                    aria-level={level + 1}
                    aria-posinset={posInSet}
                    aria-setsize={setSize}
                    aria-selected={isSelected}
                    {...(hasChildren ? { 'aria-expanded': isExpanded } : {})}
                    className={`flex min-h-11 items-center gap-1 rounded px-2 py-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] sm:min-h-0 ${
                      isSelected
                        ? 'bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)]'
                          : 'text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]'
                    }`}
                    style={{ paddingLeft: `${8 + indent}px` }}
                    onClick={() => {
                      moveFocus(index);
                      selectOU(node.dn);
                    }}
                    onKeyDown={(e) => handleRowKeyDown(e, index, row)}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          moveFocus(index);
                          toggleExpand(node.dn);
                        }}
                        aria-label={isExpanded ? 'Collapse' : 'Expand'}
                        tabIndex={-1}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-[var(--color-border-secondary)] sm:min-h-0 sm:min-w-0 sm:p-0.5"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span className="w-4 flex-none max-sm:w-11 pointer-coarse:w-11" aria-hidden="true" />
                    )}
                    <Folder className="h-4 w-4 text-[var(--color-text-tertiary)] flex-shrink-0" aria-hidden="true" />
                    <span className="text-sm truncate flex-1">{node.name}</span>
                    {isLinked && (
                      <span className="flex-shrink-0 text-xs text-[var(--color-text-secondary)]">Linked</span>
                    )}
                    {isSelected && (
                      <Check className="h-4 w-4 text-[var(--color-tint-primary-text)] flex-shrink-0" aria-hidden="true" />
                    )}
                  </div>
                );
              })}
              {ous.length === 0 && (
                <div role="status" className="px-3 py-4 text-center text-sm text-[var(--color-text-secondary)]">
                  {ouState === 'loading' ? (
                    'Loading organizational units…'
                  ) : ouState === 'error' ? (
                    <>
                      <p className="mb-2 text-[var(--color-tint-error-text)]">Could not load organizational units.</p>
                      <Button variant="outline" size="sm" onClick={loadOUs}>Try again</Button>
                    </>
                  ) : (
                    'No organizational units found'
                  )}
                </div>
              )}
            </div>
          </div>
          {selectedOU && (
            <p className="mt-2 text-xs text-[var(--color-text-secondary)] font-mono truncate">
              {selectedOU}
            </p>
          )}
          {linkedOUDns.size > 0 && (
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
              This policy is already linked to the OUs marked “Linked”.
            </p>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Checkbox
              id="enabled"
              checked={enabled}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setEnabled(e.target.checked)}
            />
            <label htmlFor="enabled" className="text-sm text-[var(--color-text-primary)]">
              Enabled
            </label>
          </div>

          <div className="flex items-center gap-3">
            <Checkbox
              id="enforced"
              checked={enforced}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setEnforced(e.target.checked)}
            />
            <label htmlFor="enforced" className="text-sm text-[var(--color-text-primary)]">
              Enforced (no override)
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="gpo-link-order" className="block text-sm font-medium text-[var(--color-text-primary)] mb-1">
            Link order
          </label>
          <Select
            id="gpo-link-order"
            value={linkOrder?.toString() ?? ''}
            onChange={(e: ChangeEvent<HTMLSelectElement>) =>
              setLinkOrder(e.target.value ? parseInt(e.target.value, 10) : undefined)
            }
            className="w-full"
          >
            {!linkedOUDns.has(normalizeDn(selectedOU)) && <option value="">Last (lowest priority)</option>}
            {Array.from({ length: maxOrderOption }, (_, index) => {
              const value = index + 1;
              const label = value === 1 ? '1 (highest priority)' : `${value}`;

              return (
                <option key={value} value={value}>
                  {label}
                </option>
              );
            })}
          </Select>
          <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
            Lower order numbers have higher priority
          </p>
        </div>
      </div>
    </Modal>
  );
}
