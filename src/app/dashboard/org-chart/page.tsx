'use client';

import { useState, useEffect, useMemo, useCallback, memo, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Search,
  ZoomIn,
  ZoomOut,
  Maximize2,
  X,
} from 'lucide-react';
import {
  PageHeader,
  Card,
  Select,
  Input,
  IconButton,
  Tooltip,
  Alert,
  EmptyState,
  ErrorState,
  SkeletonText,
  StatusBadge,
  ErrorBoundary,
} from '@/components/ui';
import { csrfFetch } from '@/lib/utils/csrf-client';

interface Employee {
  dn: string;
  displayName: string;
  title: string;
  manager: string | null;
  department: string;
  mail: string;
  sAMAccountName: string;
  enabled: boolean;
}

interface OU {
  dn: string;
  name: string;
}

interface TreeNode extends Employee {
  children: TreeNode[];
}

interface PersonCardProps {
  node: TreeNode;
  isExpanded: boolean;
  expandedNodes: Set<string>;
  onToggle: (dn: string) => void;
  onSelect: (node: TreeNode) => void;
  selectedDn: string | null;
}

const PersonCard = memo(function PersonCard({
  node,
  isExpanded,
  expandedNodes,
  onToggle,
  onSelect,
  selectedDn,
}: PersonCardProps) {
  const hasChildren = node.children.length > 0;
  const initials = node.displayName
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0])
    .join('');
  const isSelected = selectedDn === node.dn;

  return (
    <div className="flex flex-col items-center">
      <button
        type="button"
        onClick={() => {
          onSelect(node);
          if (hasChildren) onToggle(node.dn);
        }}
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-pressed={isSelected}
        className={[
          'relative flex items-center gap-3 rounded-[var(--radius-lg)] border px-4 py-3',
          'bg-[var(--color-bg-primary)] shadow-[var(--shadow-sm)]',
          'transition-[border-color,box-shadow,background-color] duration-[var(--duration-fast)]',
          'hover:shadow-[var(--shadow-md)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]',
          isSelected
            ? 'border-[var(--color-primary-600)]'
            : 'border-[var(--color-border-primary)]',
          hasChildren ? 'cursor-pointer' : '',
        ].join(' ')}
      >
        <div
          className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[var(--radius-full)] bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)] text-sm font-semibold"
          aria-hidden="true"
        >
          {initials}
        </div>
        <div className="text-left min-w-0">
          <p className="font-medium text-sm text-[var(--color-text-primary)] truncate">
            {node.displayName}
          </p>
          {node.title && (
            <p className="text-xs text-[var(--color-text-secondary)] truncate">{node.title}</p>
          )}
          {node.department && (
            <p className="text-xs text-[var(--color-text-tertiary)] truncate">
              {node.department}
            </p>
          )}
        </div>
        {hasChildren && (
          <span
            className="absolute -bottom-3 left-1/2 -translate-x-1/2 flex h-5 w-5 items-center justify-center rounded-[var(--radius-full)] bg-[var(--color-primary-600)] text-white"
            aria-hidden="true"
          >
            {isExpanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </span>
        )}
      </button>

      {hasChildren && isExpanded && (
        <>
          <div className="h-6 w-px bg-[var(--color-border-secondary)]" />
          {/* Each child draws its half of the connector, so the line ends at the outer children. */}
          <div className="grid grid-flow-col justify-center">
            {node.children.map((child, index) => (
              <div key={child.dn} className="relative flex flex-col items-center px-4">
                {node.children.length > 1 && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-0 h-px bg-[var(--color-border-secondary)] ${
                      index === 0 ? 'left-1/2 right-0' : index === node.children.length - 1 ? 'left-0 right-1/2' : 'left-0 right-0'
                    }`}
                  />
                )}
                <div className="h-6 w-px bg-[var(--color-border-secondary)]" />
                <PersonCard
                  node={child}
                  isExpanded={expandedNodes.has(child.dn)}
                  expandedNodes={expandedNodes}
                  onToggle={onToggle}
                  onSelect={onSelect}
                  selectedDn={selectedDn}
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}, arePersonCardPropsEqual);

// Custom memo comparator: a card needs to re-render only when its own data,
// its own expansion, or (if it is expanded and thus renders descendants) the
// shared expansion Set / selection changes.
function arePersonCardPropsEqual(
  prev: PersonCardProps,
  next: PersonCardProps
): boolean {
  if (prev.node !== next.node) return false;
  if (prev.isExpanded !== next.isExpanded) return false;
  if (prev.onToggle !== next.onToggle) return false;
  if (prev.onSelect !== next.onSelect) return false;
  if ((prev.selectedDn === prev.node.dn) !== (next.selectedDn === next.node.dn))
    return false;
  if (!next.isExpanded) return true;
  return (
    prev.expandedNodes === next.expandedNodes && prev.selectedDn === next.selectedDn
  );
}

function ChartTree({
  nodes,
  expandedNodes,
  onToggle,
  onSelect,
  selectedDn,
  search,
}: {
  nodes: TreeNode[];
  expandedNodes: Set<string>;
  onToggle: (dn: string) => void;
  onSelect: (node: TreeNode) => void;
  selectedDn: string | null;
  search: string;
}) {
  const { filteredNodes, effectiveExpanded } = useMemo(() => {
    if (!search) return { filteredNodes: nodes, effectiveExpanded: expandedNodes };
    const searchLower = search.toLowerCase();
    const forced = new Set<string>();
    const filterTree = (node: TreeNode): TreeNode | null => {
      const matches =
        node.displayName.toLowerCase().includes(searchLower) ||
        node.title?.toLowerCase().includes(searchLower) ||
        node.department?.toLowerCase().includes(searchLower);
      const filteredChildren = node.children
        .map(filterTree)
        .filter(Boolean) as TreeNode[];
      if (matches || filteredChildren.length > 0) {
        forced.add(node.dn);
        return { ...node, children: filteredChildren };
      }
      return null;
    };
    const pruned = nodes.map(filterTree).filter(Boolean) as TreeNode[];
    return { filteredNodes: pruned, effectiveExpanded: forced };
  }, [nodes, search, expandedNodes]);

  // A wide chart opens on its middle, where the top of the tree is.
  const treesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = treesRef.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [nodes]);

  if (filteredNodes.length === 0) {
    return (
      <div className="p-8">
        <EmptyState
          title={search ? 'No one matches this search' : 'No enabled users in this OU'}
          description={search ? 'Search by name, title or department.' : 'Choose another OU. Disabled accounts are not shown.'}
          variant="compact"
        />
      </div>
    );
  }

  const card = (node: TreeNode) => (
    <PersonCard
      key={node.dn}
      node={node}
      isExpanded={effectiveExpanded.has(node.dn)}
      expandedNodes={effectiveExpanded}
      onToggle={onToggle}
      onSelect={onSelect}
      selectedDn={selectedDn}
    />
  );
  // People outside any reporting line wrap below the trees instead of widening the chart.
  const trees = filteredNodes.filter((n) => n.children.length > 0);
  const alone = filteredNodes.filter((n) => n.children.length === 0);

  return (
    <>
      {trees.length > 0 && (
        <div ref={treesRef} className="overflow-x-auto">
          <div className="mx-auto flex w-max min-w-full justify-center gap-12 p-8">{trees.map(card)}</div>
        </div>
      )}
      {alone.length > 0 && (
        <div className="p-6">
          {trees.length > 0 && (
            <h2 className="mb-3 text-center text-xs font-medium text-[var(--color-text-tertiary)]">
              No manager or reports in this OU
            </h2>
          )}
          <div className="flex flex-wrap justify-center gap-4">{alone.map(card)}</div>
        </div>
      )}
    </>
  );
}

function extractOUName(dn: string): string {
  const match = dn.match(/^OU=([^,]+)/i);
  return match ? match[1] : dn;
}

/** A link that would close a manager loop is dropped, so nobody in the loop disappears. */
function buildTree(employees: Employee[]): TreeNode[] {
  const nodeMap = new Map<string, TreeNode>(employees.map((e) => [e.dn, { ...e, children: [] }]));
  const parentOf = new Map<string, string>();
  const roots: TreeNode[] = [];

  nodeMap.forEach((node) => {
    const manager = node.manager ? nodeMap.get(node.manager) : undefined;
    let up: string | undefined = manager?.dn;
    while (up && up !== node.dn) up = parentOf.get(up);
    if (manager && !up) {
      parentOf.set(node.dn, manager.dn);
      manager.children.push(node);
    } else {
      roots.push(node);
    }
  });

  const byName = (a: TreeNode, b: TreeNode) => a.displayName.localeCompare(b.displayName);
  nodeMap.forEach((node) => node.children.sort(byName));
  return roots.sort(byName);
}

export default function OrgChartPage() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [ous, setOUs] = useState<OU[]>([]);
  const [selectedOU, setSelectedOU] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState(1);
  const [selectedPerson, setSelectedPerson] = useState<Employee | null>(null);
  const detailRef = useRef<HTMLElement>(null);
  const [ousError, setOusError] = useState(false);
  const [truncated, setTruncated] = useState(false);

  const loadOUs = useCallback(async (signal?: AbortSignal) => {
    try {
      setOusError(false);
      const response = await csrfFetch('/api/ous', { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const ouList = (data.items || data || []).map((ou: any) => ({
        dn: ou.dn || ou.distinguishedName,
        name: ou.name || ou.ou || extractOUName(ou.dn || ''),
      }));
      setOUs(ouList);
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      console.error('Failed to load OUs:', e);
      setOusError(true);
    }
  }, []);

  const loadOrgChart = useCallback(async (ouDn: string, signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    setEmployees([]);
    setSelectedPerson(null);
    setSearch('');
    try {
      const response = await csrfFetch(
        `/api/users?pageSize=1000&ou=${encodeURIComponent(ouDn)}`,
        { signal }
      );
      if (!response.ok) throw new Error('Unable to load users. Check your connection and try again.');

      const data = await response.json();
      const users: Employee[] = (data.items || []).map((u: any) => {
        const uac = parseInt(u.userAccountControl) || 0;
        const isDisabled = (uac & 2) !== 0;
        return {
          dn: u.dn || u.distinguishedName || '',
          displayName: u.displayName || u.name || 'Unknown',
          title: u.title || '',
          manager: u.manager || null,
          department: u.department || '',
          mail: u.mail || u.email || '',
          sAMAccountName: u.sAMAccountName || u.samAccountName || '',
          enabled: u.enabled === true || (!isDisabled && u.enabled !== false),
        };
      });

      // Only enabled users; keep untitled users so managers without a title
      // don't get dropped (which would orphan their reports).
      const filteredUsers = users.filter((u) => u.enabled);

      setEmployees(filteredUsers);
      setTruncated(Boolean(data.totalIsEstimate) || data.total > (data.items || []).length);
      setExpandedNodes(new Set(buildTree(filteredUsers).map((m) => m.dn)));
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      setError(e.message || 'Connection error');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    loadOUs(ac.signal);
    return () => ac.abort();
  }, [loadOUs]);

  useEffect(() => {
    if (!selectedOU) return;
    const ac = new AbortController();
    loadOrgChart(selectedOU, ac.signal);
    return () => ac.abort();
  }, [selectedOU, loadOrgChart]);

  const treeData = useMemo(() => buildTree(employees), [employees]);

  const toggleNode = useCallback((dn: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(dn)) next.delete(dn);
      else next.add(dn);
      return next;
    });
  }, []);

  const handleSelectPerson = useCallback((node: TreeNode) => {
    setSelectedPerson({
      dn: node.dn,
      displayName: node.displayName,
      title: node.title,
      manager: node.manager,
      department: node.department,
      mail: node.mail,
      sAMAccountName: node.sAMAccountName,
      enabled: node.enabled,
    });
    // On a narrow screen the details are below the chart.
    if (window.matchMedia?.('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView?.({ block: 'nearest' }));
    }
  }, []);

  const handleZoomIn = () => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)));
  const handleZoomOut = () => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)));
  const handleZoomReset = () => setZoom(1);

  const stats = useMemo(() => {
    const names = new Set(employees.map((e) => e.dn));
    const managers = new Set(employees.map((e) => e.manager).filter((m) => m && names.has(m)));
    return { total: employees.length, managers: managers.size, topLevel: treeData.length };
  }, [employees, treeData]);

  const hasChart = Boolean(selectedOU) && !loading && !error && employees.length > 0;
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  return (
    <div className="flex flex-col gap-3 lg:h-full lg:min-h-[32rem]">
      <PageHeader
        className="mb-3"
        title="Org chart"
        subtitle="Who reports to whom, from the Manager attribute of each account"
      />

      {ousError ? (
        <ErrorState message="Unable to load organizational units." onRetry={() => loadOUs()} />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="org-chart-ou" className="sr-only">
            Organizational unit
          </label>
          <div className="w-full sm:w-64">
            <Select id="org-chart-ou" value={selectedOU} onChange={(e) => setSelectedOU(e.target.value)}>
              <option value="">Choose an OU</option>
              {ous.map((ou) => (
                <option key={ou.dn} value={ou.dn}>
                  {ou.name}
                </option>
              ))}
            </Select>
          </div>
          {hasChart && (
            <>
              <div className="w-full sm:w-72">
                <label htmlFor="org-chart-search" className="sr-only">
                  Search employees
                </label>
                <Input
                  id="org-chart-search"
                  placeholder="Search by name, title or department"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
                  autoComplete="off"
                />
              </div>
              <div className="ms-auto flex items-center gap-1" role="toolbar" aria-label="Chart zoom">
                <Tooltip content="Zoom out" side="bottom">
                  <IconButton variant="ghost" size="sm" onClick={handleZoomOut} icon={<ZoomOut className="h-4 w-4" aria-hidden="true" />} aria-label="Zoom out" disabled={zoom <= 0.5} />
                </Tooltip>
                <span className="min-w-[3rem] text-center text-xs font-medium tabular-nums text-[var(--color-text-secondary)]">
                  {Math.round(zoom * 100)}%
                </span>
                <Tooltip content="Zoom in" side="bottom">
                  <IconButton variant="ghost" size="sm" onClick={handleZoomIn} icon={<ZoomIn className="h-4 w-4" aria-hidden="true" />} aria-label="Zoom in" disabled={zoom >= 2} />
                </Tooltip>
                <Tooltip content="Reset zoom" side="bottom">
                  <IconButton variant="ghost" size="sm" onClick={handleZoomReset} icon={<Maximize2 className="h-4 w-4" aria-hidden="true" />} aria-label="Reset zoom" />
                </Tooltip>
              </div>
            </>
          )}
        </div>
      )}

      {hasChart && (
        <p className="text-xs tabular-nums text-[var(--color-text-tertiary)]">
          {count(stats.total, 'enabled user')} · {count(stats.managers, 'manager')} · {stats.topLevel} without a manager in this OU
        </p>
      )}
      {hasChart && truncated && (
        <Alert variant="warning" description="This OU has more users than one chart can load. Some people and reporting lines are missing." />
      )}

      {!selectedOU ? (
        !ousError && (
          <p className="py-16 text-center text-sm text-[var(--color-text-secondary)]">
            Choose an OU to see its reporting lines.
          </p>
        )
      ) : (
        <div className={`grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)] ${selectedPerson ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
          <Card padding="none" aria-label="Organization chart" className="min-h-0 min-w-0 overflow-hidden">
            <div className="h-full min-h-[min(360px,60dvh)] overflow-auto">
              {loading ? (
                <div className="p-8">
                  <SkeletonText lines={5} />
                </div>
              ) : error ? (
                <div className="p-6">
                  <ErrorState message={error} onRetry={() => loadOrgChart(selectedOU)} />
                </div>
              ) : (
                <ErrorBoundary fallback={<div className="p-6"><ErrorState message="Failed to render organization chart" onRetry={() => loadOrgChart(selectedOU)} /></div>}>
                  {/* CSS zoom, unlike a transform, keeps the scroll area in step with the chart. */}
                  <div style={{ zoom }}>
                    <ChartTree
                      nodes={treeData}
                      expandedNodes={expandedNodes}
                      onToggle={toggleNode}
                      onSelect={handleSelectPerson}
                      selectedDn={selectedPerson?.dn ?? null}
                      search={search}
                    />
                  </div>
                </ErrorBoundary>
              )}
            </div>
          </Card>

          {selectedPerson && (
            <aside
              ref={detailRef}
              aria-label="Selected person"
              className="min-h-0 scroll-mb-20 overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-primary)] bg-[var(--color-bg-primary)] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="break-words text-base font-semibold text-[var(--color-text-primary)]">
                    {selectedPerson.displayName}
                  </h2>
                  {selectedPerson.title && (
                    <p className="text-sm text-[var(--color-text-secondary)]">{selectedPerson.title}</p>
                  )}
                </div>
                <IconButton
                  variant="ghost"
                  size="sm"
                  icon={<X className="h-4 w-4" aria-hidden="true" />}
                  aria-label="Clear selection"
                  onClick={() => setSelectedPerson(null)}
                />
              </div>
              <PersonDetail person={selectedPerson} employees={employees} />
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

function PersonDetail({
  person,
  employees,
}: {
  person: Employee;
  employees: Employee[];
}) {
  const manager = person.manager ? employees.find((e) => e.dn === person.manager) : null;
  const reports = employees.filter((e) => e.manager === person.dn);
  const rows: [string, React.ReactNode][] = [
    ['sAMAccountName', person.sAMAccountName ? <span className="font-mono text-xs">{person.sAMAccountName}</span> : '—'],
    [
      'Email',
      person.mail ? (
        <a
          // The address is encoded: directory data could otherwise add headers such as `?cc=` to the mailto: URL.
          href={`mailto:${encodeURIComponent(person.mail)}`}
          className="rounded text-[var(--color-text-link)] hover:text-[var(--color-text-link-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
        >
          {person.mail}
        </a>
      ) : (
        '—'
      ),
    ],
    ['Department', person.department || '—'],
    // A manager outside the chosen OU is not loaded, so only the name from the DN is known.
    ['Manager', manager ? manager.displayName : person.manager?.match(/^CN=((?:\\.|[^,])+)/i)?.[1].replace(/\\(.)/g, '$1') || '—'],
    ['Direct reports in this OU', <span key="n" className="tabular-nums">{reports.length}</span>],
    ['Distinguished name', <span key="dn" className="font-mono text-xs">{person.dn}</span>],
  ];

  return (
    <dl className="mt-4 space-y-3">
      {!person.enabled && <StatusBadge status="disabled" size="xs" />}
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-[var(--color-text-tertiary)]">{label}</dt>
          <dd className="break-all text-sm text-[var(--color-text-primary)]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
