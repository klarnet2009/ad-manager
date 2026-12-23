'use client';

import { useState, useEffect, useRef, useCallback, useMemo, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import {
  Folder,
  Search,
} from 'lucide-react';
import {
  Button,
  Input,
  Card,
  PageHeader,
  Tabs,
  StatusBadge,
  ErrorState,
  SkeletonText,
  SkeletonTable,
  ErrorBoundary,
} from '@/components/ui';
import dynamic from 'next/dynamic';
import TreeView, { TreeNode } from '@/components/ui/TreeView';
import { csrfFetch } from '@/lib/utils/csrf-client';

const OUEditModal = dynamic(() => import('./OUEditModal'), { ssr: false });


interface OrganizationalUnit {
  id: string;
  name: string;
  dn: string;
  description: string;
  managedBy: string;
  isProtected: boolean;
  gpoLinks: string[];
  whenCreated: string;
  whenChanged: string;
}

interface OUContents {
  users: { id: string; displayName: string; samAccountName: string; enabled: boolean }[];
  groups: { id: string; name: string; groupType: 'Security' | 'Distribution' }[];
  computers: { id: string; name: string; enabled: boolean }[];
  ous: { id: string; name: string; dn: string }[];
  counts?: { users?: number; groups?: number; computers?: number };
}

/**
 * Filter a tree by node name (case-insensitive). Branches whose ancestor names
 * contain the term — or whose own name does — are preserved and the ancestor
 * chain is force-expanded.
 */
function filterTreeBySearch(
  nodes: TreeNode[],
  searchLower: string,
  forced: Set<string>
): TreeNode[] {
  const recurse = (node: TreeNode): TreeNode | null => {
    const matches = node.name.toLowerCase().includes(searchLower);
    const filteredChildren = (node.children ?? [])
      .map(recurse)
      .filter(Boolean) as TreeNode[];
    if (matches || filteredChildren.length > 0) {
      forced.add(node.id);
      return { ...node, children: filteredChildren };
    }
    return null;
  };
  return nodes.map(recurse).filter(Boolean) as TreeNode[];
}

function StructureAutoOpener({ onAutoOpen }: { onAutoOpen: (dn: string) => void }) {
  const searchParams = useSearchParams();
  const ou = searchParams.get('ou');
  const calledRef = useRef(false);

  useEffect(() => {
    if (ou && !calledRef.current) {
      calledRef.current = true;
      setTimeout(() => onAutoOpen(ou), 500);
    }
  }, [ou, onAutoOpen]);

  return null;
}

type ContentTab = 'children' | 'users' | 'groups' | 'computers';

/** The ancestors of a node and the node itself. DNs compare without case. */
function findPath(nodes: TreeNode[], id: string): TreeNode[] {
  for (const node of nodes) {
    if (node.id.toLowerCase() === id.toLowerCase()) return [node];
    const below = findPath(node.children ?? [], id);
    if (below.length) return [node, ...below];
  }
  return [];
}

const READ_ONLY_NOTE =
  'Read-only. Create, move and delete OUs in Active Directory Users and Computers (ADUC).';

function StructurePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const [isLoading, setIsLoading] = useState(true);
  const [treeData, setTreeData] = useState<TreeNode[]>([]);
  // Only the DN is stored: a node taken from the filtered tree would be missing children.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    new Set(['root', 'dc-company-local'])
  );
  const [ouContents, setOuContents] = useState<OUContents | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<ContentTab>('children');

  const [loadingContents, setLoadingContents] = useState(false);
  const [contentsError, setContentsError] = useState<string | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [baseDn, setBaseDn] = useState('');
  const contentsRequest = useRef(0);

  // Read-only details modal (this page does not call the OU write endpoints).
  const [isOUModalOpen, setIsOUModalOpen] = useState(false);
  const [editingOU, setEditingOU] = useState<OrganizationalUnit | null>(null);

  async function loadOUTreeData(signal?: AbortSignal) {
    try {
      setIsLoading(true);
      setTreeError(null);
      const response = await csrfFetch('/api/ous', { signal });
      if (!response.ok) {
        throw new Error('Unable to load OUs. Check your connection and try again.');
      }
      const data = await response.json();

      const ous = data.items || [];
      const baseDN: string = data.baseDN || '';
      setBaseDn(baseDN);

      const rootNode: TreeNode = {
        id: 'root',
        name: baseDN
          .split(',')
          .filter((p: string) => p.startsWith('DC='))
          .map((p: string) => p.substring(3))
          .join('.'),
        type: 'domain',
        children: [],
      };

      const ouMap = new Map<string, TreeNode>();
      ouMap.set(baseDN.toLowerCase(), rootNode);

      for (const ou of ous) {
        const node: TreeNode = {
          id: ou.dn,
          name: ou.name || 'Unknown',
          type: 'ou',
          children: [],
        };
        ouMap.set(ou.dn.toLowerCase(), node);
      }

      for (const ou of ous) {
        const node = ouMap.get(ou.dn.toLowerCase());
        if (!node) continue;

        const parts = ou.dn.split(',');
        const parentDN = parts.slice(1).join(',').toLowerCase();
        const parent = ouMap.get(parentDN);

        if (parent) {
          parent.children = parent.children || [];
          parent.children.push(node);
        } else {
          rootNode.children = rootNode.children || [];
          rootNode.children.push(node);
        }
      }

      setTreeData([rootNode]);
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('Failed to load OUs:', error);
      setTreeError(error?.message || 'Unable to load organizational units. Check your connection and try again.');
      setTreeData([]);
    } finally {
      if (!signal?.aborted) {
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    const ac = new AbortController();
    loadOUTreeData(ac.signal);
    return () => ac.abort();
  }, []);

  const loadOUContents = useCallback(async (node: TreeNode) => {
    setLoadingContents(true);
    setContentsError(null);
    setOuContents(null);
    // Only the newest request may write, or a slow answer shows one OU under another's name.
    const request = ++contentsRequest.current;
    try {
      const dn = node.id === 'root' ? baseDn : node.id;

      const response = await csrfFetch(`/api/ous/contents?dn=${encodeURIComponent(dn)}`);
      if (!response.ok) {
        throw new Error(`Failed to fetch OU contents (HTTP ${response.status})`);
      }
      const data = await response.json();
      if (request !== contentsRequest.current) return;

      setOuContents(data);
    } catch (error: any) {
      if (request !== contentsRequest.current) return;
      console.error('Error loading OU contents:', error);
      setContentsError(error?.message || 'Unable to load OU contents. Check your connection and try again.');
    } finally {
      if (request === contentsRequest.current) setLoadingContents(false);
    }
  }, [baseDn]);

  const clearAutoOpenId = useCallback(() => {
    if (searchParams.has('ou')) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('ou');
      const newQuery = params.toString() ? `?${params.toString()}` : '';
      router.replace(`${pathname}${newQuery}`, { scroll: false });
    }
  }, [searchParams, pathname, router]);

  const handleAutoOpen = useCallback(
    (dn: string) => {
      const partialNode: TreeNode = {
        id: dn,
        name: dn.split(',')[0].replace('OU=', '').replace('DC=', ''),
        type: 'ou',
        children: [],
      };
      setSelectedId(dn);
      loadOUContents(partialNode).finally(() => {
        clearAutoOpenId();
      });
    },
    [clearAutoOpenId, loadOUContents]
  );

  const selectedPath = useMemo(
    () => (selectedId ? findPath(treeData, selectedId) : []),
    [treeData, selectedId]
  );
  const selectedNode = selectedPath[selectedPath.length - 1] ?? null;

  // Open the branch down to the selection, so a linked OU is visible in the tree.
  useEffect(() => {
    if (selectedPath.length < 2) return;
    const ancestors = selectedPath.slice(0, -1).map((n) => n.id);
    setExpandedIds((prev) =>
      ancestors.every((id) => prev.has(id)) ? prev : new Set([...prev, ...ancestors])
    );
    // Only when the selection changes, or collapsing an ancestor would undo itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, treeData.length]);

  const handleNodeSelect = (node: TreeNode) => {
    setSelectedId(node.id);
    setActiveTab('children');
    loadOUContents(node);
    // On a narrow screen the contents are below the tree.
    if (window.matchMedia?.('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView?.({ block: 'start' }));
    }
  };

  /**
   * This page does not call the OU write endpoints. The only context-menu action
   * we honor is "edit", which opens a read-only details modal. Create / Move /
   * Delete are removed from TreeView in read-only mode, but we still no-op them
   * defensively here in case a future caller wires them up.
   */
  const handleContextMenu = (node: TreeNode, action: string) => {
    if (action === 'edit') {
      openDetailsForNode(node);
    }
  };

  const openDetailsForNode = (node: TreeNode) => {
    setEditingOU({
      id: node.id,
      name: node.name,
      dn: node.id,
      description: '',
      managedBy: '',
      isProtected: false,
      gpoLinks: [],
      whenCreated: '',
      whenChanged: '',
    });
    setIsOUModalOpen(true);
  };

  // Derive the visible tree + force-expanded ancestor set while filtering.
  const { visibleTree, visibleExpandedIds } = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) {
      return { visibleTree: treeData, visibleExpandedIds: expandedIds };
    }
    const forced = new Set<string>();
    const pruned = filterTreeBySearch(treeData, term, forced);
    return { visibleTree: pruned, visibleExpandedIds: forced };
  }, [treeData, searchTerm, expandedIds]);

  // childCount used by the read-only OU details modal.
  const editingChildCount = useMemo(
    () => (editingOU ? findPath(treeData, editingOU.id).pop()?.children?.length : undefined),
    [editingOU, treeData]
  );

  const childOUs = selectedNode?.children ?? [];

  // Counts appear only once the contents are loaded, so nothing shows as zero by mistake.
  const tabLabel = (label: string, count?: number) => (
    <span className="inline-flex items-center gap-1.5">
      {label}
      {count !== undefined && (
        <span className="tabular-nums text-[var(--color-text-tertiary)]">{count}</span>
      )}
    </span>
  );
  const tabItems = [
    { value: 'children', label: tabLabel('Child OUs', childOUs.length) },
    { value: 'users', label: tabLabel('Users', ouContents?.users.length) },
    { value: 'groups', label: tabLabel('Groups', ouContents?.groups.length) },
    { value: 'computers', label: tabLabel('Computers', ouContents?.computers.length) },
  ];

  if (isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Organizational units" subtitle={READ_ONLY_NOTE} />
        <Card padding="none">
          <div className="grid grid-cols-1 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="border-b border-[var(--color-border-primary)] p-4 lg:border-b-0 lg:border-r">
              <SkeletonText lines={8} size="sm" />
            </div>
            <div className="p-4">
              <SkeletonTable rows={6} columns={3} />
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 lg:h-full lg:min-h-[28rem]">
      <Suspense fallback={null}>
        <StructureAutoOpener onAutoOpen={handleAutoOpen} />
      </Suspense>

      <PageHeader title="Organizational units" subtitle={READ_ONLY_NOTE} />

      {treeError ? (
        <ErrorState message={treeError} onRetry={() => loadOUTreeData()} />
      ) : (
        <Card padding="none" className="overflow-hidden lg:min-h-0 lg:flex-1">
          <div className="grid grid-cols-1 lg:h-full lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
            {/* Left panel: tree */}
            <div className="flex min-h-0 flex-col border-b border-[var(--color-border-primary)] lg:border-b-0 lg:border-r">
              <div className="p-3">
                <label htmlFor="ou-tree-search" className="sr-only">
                  Filter OUs
                </label>
                <Input
                  id="ou-tree-search"
                  placeholder="Filter OUs"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
                  autoComplete="off"
                />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-lg:max-h-[45dvh]">
                <ErrorBoundary fallback={<div className="p-4"><ErrorState message="Failed to display organizational unit tree" onRetry={() => loadOUTreeData()} /></div>}>
                  <TreeView
                    data={visibleTree}
                    selectedId={selectedNode?.id}
                    onSelect={handleNodeSelect}
                    expandedIds={visibleExpandedIds}
                    onExpandedChange={setExpandedIds}
                    onContextMenu={handleContextMenu}
                    showCounts={false}
                    showContextMenu={true}
                    readOnly={true}
                  />
                </ErrorBoundary>
                {searchTerm.trim() && visibleTree.length === 0 && (
                  <p className="p-3 text-sm text-[var(--color-text-tertiary)]">No OU name contains “{searchTerm.trim()}”.</p>
                )}
              </div>
            </div>

            {/* Right panel: detail */}
            <div ref={detailRef} className="min-h-0 min-w-0 scroll-mt-16 p-4 lg:overflow-y-auto">
              {selectedNode ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="break-words text-lg font-semibold text-[var(--color-text-primary)]">
                        {selectedNode.name}
                      </h2>
                      <p className="break-all font-mono text-xs text-[var(--color-text-secondary)]">
                        {selectedNode.id === 'root' ? baseDn : selectedNode.id}
                      </p>
                    </div>
                    {selectedNode.type === 'ou' && (
                      <Button variant="outline" size="sm" onClick={() => openDetailsForNode(selectedNode)}>
                        Properties
                      </Button>
                    )}
                  </div>

                  <div className="mt-4">
                    {loadingContents ? (
                      <SkeletonTable rows={6} columns={3} />
                    ) : contentsError ? (
                      <ErrorState
                        message={contentsError}
                        onRetry={() => loadOUContents(selectedNode)}
                      />
                    ) : (
                      <Tabs
                        tabs={tabItems}
                        value={activeTab}
                        onValueChange={(v) => setActiveTab(v as ContentTab)}
                        variant="line"
                        size="sm"
                        aria-label="OU contents"
                      >
                        <div className="pt-2">
                          {activeTab === 'children' && (
                            <ChildrenTable rows={childOUs} onOpen={handleNodeSelect} />
                          )}
                          {activeTab === 'users' && ouContents && (
                            <UsersTable rows={ouContents.users} />
                          )}
                          {activeTab === 'groups' && ouContents && (
                            <GroupsTable rows={ouContents.groups} />
                          )}
                          {activeTab === 'computers' && ouContents && (
                            <ComputersTable rows={ouContents.computers} />
                          )}
                        </div>
                      </Tabs>
                    )}
                  </div>
                </>
              ) : (
                <p className="py-10 text-center text-sm text-[var(--color-text-secondary)]">
                  Choose an OU in the tree to see its users, groups and computers.
                </p>
              )}
            </div>
          </div>
        </Card>
      )}

      <OUEditModal
        isOpen={isOUModalOpen}
        onClose={() => {
          setIsOUModalOpen(false);
          setEditingOU(null);
        }}
        ou={editingOU}
        childCount={editingChildCount}
      />
    </div>
  );
}

// ── Small per-tab tables ─────────────────────────────────────────────────────

function MiniTable<T>({
  rows,
  columns,
  emptyTitle,
}: {
  rows: T[];
  columns: { key: string; header: string; render: (row: T) => React.ReactNode }[];
  emptyTitle: string;
}) {
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-[var(--color-text-tertiary)]">{emptyTitle}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-[var(--color-border-primary)]">
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className="px-2 py-2 text-left text-xs font-medium text-[var(--color-text-tertiary)]"
              >
                {col.header || <span className="sr-only">Open</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-border-primary)]">
          {rows.map((row, i) => (
            <tr
              key={(row as any).id ?? i}
              className="hover:bg-[var(--color-bg-hover)] transition-colors duration-[var(--duration-fast)]"
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  className="px-2 py-2 text-sm text-[var(--color-text-primary)] max-sm:py-3"
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AccountState({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <span className="text-[var(--color-text-secondary)]">Enabled</span>
  ) : (
    <StatusBadge status="disabled" size="xs" />
  );
}

// The DN is encoded: it can contain '=', ',', '+', '#' and other reserved query characters.
function ViewLink({ page, id, name }: { page: 'users' | 'groups' | 'computers'; id: string; name: string }) {
  return (
    <Link
      href={`/dashboard/${page}?id=${encodeURIComponent(id)}`}
      aria-label={`View ${name}`}
      className="inline-flex min-h-6 items-center rounded text-sm text-[var(--color-text-link)] hover:text-[var(--color-text-link-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-end"
    >
      View
    </Link>
  );
}

function ChildrenTable({ rows, onOpen }: { rows: TreeNode[]; onOpen: (node: TreeNode) => void }) {
  return (
    <MiniTable
      rows={rows}
      emptyTitle="No child OUs"
      columns={[
        {
          key: 'name',
          header: 'Name',
          render: (row) => (
            <button
              type="button"
              onClick={() => onOpen(row)}
              className="inline-flex min-h-6 items-center gap-2 rounded text-left font-medium hover:text-[var(--color-text-link-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] max-sm:min-h-11"
            >
              <Folder className="h-4 w-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
              {row.name}
            </button>
          ),
        },
      ]}
    />
  );
}

function UsersTable({
  rows,
}: {
  rows: { id: string; displayName: string; samAccountName: string; enabled: boolean }[];
}) {
  return (
    <MiniTable
      rows={rows}
      emptyTitle="No users in this OU"
      columns={[
        {
          key: 'name',
          header: 'Name',
          render: (row) => (
            <>
              <span className="font-medium">{row.displayName || row.samAccountName}</span>
              <span className="block font-mono text-xs text-[var(--color-text-secondary)]">{row.samAccountName}</span>
            </>
          ),
        },
        { key: 'status', header: 'Status', render: (row) => <AccountState enabled={row.enabled} /> },
        { key: 'actions', header: '', render: (row) => <ViewLink page="users" id={row.id} name={row.displayName} /> },
      ]}
    />
  );
}

function GroupsTable({
  rows,
}: {
  rows: { id: string; name: string; groupType: 'Security' | 'Distribution' }[];
}) {
  return (
    <MiniTable
      rows={rows}
      emptyTitle="No groups in this OU"
      columns={[
        { key: 'name', header: 'Name', render: (row) => <span className="font-medium">{row.name}</span> },
        {
          key: 'type',
          header: 'Type',
          render: (row) => <span className="text-[var(--color-text-secondary)]">{row.groupType}</span>,
        },
        { key: 'actions', header: '', render: (row) => <ViewLink page="groups" id={row.id} name={row.name} /> },
      ]}
    />
  );
}

function ComputersTable({
  rows,
}: {
  rows: { id: string; name: string; enabled: boolean }[];
}) {
  return (
    <MiniTable
      rows={rows}
      emptyTitle="No computers in this OU"
      columns={[
        { key: 'name', header: 'Name', render: (row) => <span className="font-medium">{row.name}</span> },
        { key: 'status', header: 'Status', render: (row) => <AccountState enabled={row.enabled} /> },
        { key: 'actions', header: '', render: (row) => <ViewLink page="computers" id={row.id} name={row.name} /> },
      ]}
    />
  );
}

export default function StructurePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <PageHeader title="Organizational units" subtitle={READ_ONLY_NOTE} />
          <Card padding="none">
            <div className="p-4">
              <SkeletonText lines={6} />
            </div>
          </Card>
        </div>
      }
    >
      <StructurePageContent />
    </Suspense>
  );
}
