'use client';

import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  Suspense,
} from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import {
  Download,
  MoreHorizontal,
  Edit,
  Monitor,
  Server,
} from 'lucide-react';
import {
  Button,
  Select,
  IconButton,
  useToast,
  PageHeader,
  ResponsiveFilterBar,
  FILTER_ITEM,
  ListFooter,
  ListToolbar,
  SearchField,
  SelectionAction,
  SelectionBar,
  StatusBadge,
  DataTable,
  DateTime,
  type TableColumn,
  DropdownMenu,
  DropdownMenuItem,
  ColumnVisibilityDropdown,
} from '../../../components/ui';
import { useColumnVisibility, type ColumnDefinition } from '@/hooks';
import dynamic from 'next/dynamic';
import { useInfiniteComputers, queryKeys } from '@/lib/query';
import { useQueryClient } from '@tanstack/react-query';
import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';
import { exportToCSV, generateFilename } from '@/lib/utils/export';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { formatRecent } from '@/lib/utils/ad-time';
import { toComputerRow, computerChanges, type Computer } from './computer-row';
import ComputersLoading from './loading';

const ComputerEditModal = dynamic(() => import('./ComputerEditModal'), { ssr: false });

const COMPUTER_AVAILABLE_COLUMNS: ColumnDefinition[] = [
  { key: 'name', label: 'Name', required: true },
  { key: 'dnsHostName', label: 'DNS host name' },
  { key: 'operatingSystem', label: 'Operating system' },
  { key: 'lastLogon', label: 'Last logon' },
  { key: 'enabled', label: 'Status' },
  { key: 'actions', label: 'Actions', required: true },
];



const PAGE_SIZE = 15;

function ComputerAutoOpener({
  onComputerFetch,
}: {
  onComputerFetch: (computer: Computer) => void;
}) {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');

  useEffect(() => {
    if (id) {
      csrfFetch(`/api/computers/${encodeURIComponent(id)}`)
        .then((res) => {
          if (!res.ok) throw new Error('Computer not found');
          return res.json();
        })
        .then((computer) => {
          if (computer && !computer.error) {
            onComputerFetch(toComputerRow(computer));
          }
        })
        .catch((err) => {
          console.error('Failed to auto-open computer:', err);
        });
    }
  }, [id, onComputerFetch]);

  return null;
}

function ComputersPageContent() {
  const { addToast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canExport = can('canExport');

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedComputers, setSelectedComputers] = useState<string[]>([]);
  const [filterStatus, setFilterStatus] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [filterOS, setFilterOS] = useState<string>('all');
  const loaderRef = useRef<HTMLDivElement>(null);

  const [sortBy, setSortBy] = useState<
    'name' | 'operatingSystem' | 'enabled' | 'lastLogon' | 'location'
  >('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingComputer, setEditingComputer] = useState<Computer | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const serverSortBy = sortBy === 'name' ? 'cn' : sortBy;
  const computersParams = useMemo(
    () => ({
      pageSize: PAGE_SIZE,
      sortBy: serverSortBy,
      sortOrder,
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(filterStatus !== 'all' ? { enabled: filterStatus === 'enabled' } : {}),
      ...(filterOS !== 'all' ? { operatingSystem: filterOS } : {}),
    }),
    [debouncedSearch, filterStatus, filterOS, serverSortBy, sortOrder]
  );

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isLoading,
    isFetchingNextPage,
    isError,
    isFetchNextPageError,
    refetch,
  } = useInfiniteComputers(computersParams);

  const rawComputers = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);
  const computers = useMemo<Computer[]>(() => rawComputers.map(toComputerRow), [rawComputers]);
  // Progressive loading: freshest page has the best-known total; estimate → "At least N".
  const lastPage = data?.pages[data.pages.length - 1];
  const totalCount = lastPage?.total ?? 0;
  const totalIsEstimate = Boolean(lastPage?.totalIsEstimate);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage && !isError) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );

    if (loaderRef.current) {
      observer.observe(loaderRef.current);
    }

    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage]);

  const {
    visibleKeys,
    toggleColumn,
    resetToDefault,
    filterVisibleColumns,
    columns: columnDefs,
  } = useColumnVisibility({
    storageKey: 'computers-table-columns',
    columns: COMPUTER_AVAILABLE_COLUMNS,
  });

  useEffect(() => {
    setSelectedComputers([]);
  }, [searchTerm, debouncedSearch, filterStatus, filterOS]);

  const selectedRows = useMemo(
    () => computers.filter((c) => selectedComputers.includes(c.id)),
    [computers, selectedComputers]
  );
  const selectedIds = useMemo(() => selectedRows.map((c) => c.id), [selectedRows]);

  const toggleComputerSelection = useCallback((id: string) => {
    setSelectedComputers((prev) =>
      prev.includes(id) ? prev.filter((cid) => cid !== id) : [...prev, id]
    );
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedComputers((prev) =>
      computers.every((c) => prev.includes(c.id)) ? [] : computers.map((c) => c.id)
    );
  }, [computers]);

  const toggleInvertSelection = useCallback(() => {
    setSelectedComputers((prev) => {
      const current = new Set(prev);
      return computers.filter((c) => !current.has(c.id)).map((c) => c.id);
    });
  }, [computers]);

  const handleEditComputer = useCallback((computer: Computer) => {
    setEditingComputer(computer);
    setIsEditModalOpen(true);
  }, []);

  const clearAutoOpenId = useCallback(() => {
    if (searchParams.has('id')) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('id');
      const newQuery = params.toString() ? `?${params.toString()}` : '';
      router.replace(`${pathname}${newQuery}`, { scroll: false });
    }
  }, [searchParams, pathname, router]);

  const handleSaveComputer = async (edited: Computer) => {
    if (!editingComputer) return;
    const changes = computerChanges(editingComputer, edited);
    if (Object.keys(changes).length === 0) return;
    const res = await csrfFetch(`/api/computers/${encodeURIComponent(editingComputer.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    });
    if (!res.ok) {
      throw new Error(await parseErrorResponse(res, 'Unable to save changes. Try again.'));
    }
    addToast('success', 'Computer saved');
    queryClient.invalidateQueries({ queryKey: queryKeys.computers.all });
  };

  const handleSort = (key: string, direction: 'asc' | 'desc') => {
    setSortBy(key as typeof sortBy);
    setSortOrder(direction);
  };

  const hasActiveFilters =
    Boolean(searchTerm) || filterStatus !== 'all' || filterOS !== 'all';

  const resetFilters = useCallback(() => {
    setSearchTerm('');
    setFilterStatus('all');
    setFilterOS('all');
  }, []);

  const handleExportCsv = () => {
    const rows = selectedRows.length > 0 ? selectedRows : computers;
    exportToCSV({
      filename: generateFilename('computers'),
      columns: ['name', 'dnsHostName', 'operatingSystem', 'enabled', 'lastLogon', 'distinguishedName'].map(
        (key) => ({ key, header: key })
      ),
      data: rows,
    });
    addToast('success', `Exported ${rows.length} row${rows.length === 1 ? '' : 's'}`);
  };

  const columns = useMemo<TableColumn<Computer>[]>(
    () => [
      {
        key: 'name',
        header: 'Name',
        mobilePriority: 'primary',
        sortable: true,
        render: (_v, c) => {
          const Icon = c.operatingSystem.includes('Server') ? Server : Monitor;
          return (
            <div className="flex items-center gap-3">
              <Icon className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)] max-md:hidden" aria-hidden="true" />
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => handleEditComputer(c)}
                  className="min-h-6 break-words text-left text-sm font-medium md:whitespace-nowrap text-[var(--color-text-primary)] hover:text-[var(--color-text-link-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] focus-visible:rounded-[var(--radius-sm)]"
                >
                  {c.name}
                </button>
                <p className="text-xs font-normal text-[var(--color-text-secondary)] md:hidden">
                  {[c.operatingSystem, `Last logon: ${formatRecent(c.lastLogon, 'Never')}`, !c.enabled && 'Disabled']
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        key: 'dnsHostName',
        header: 'DNS host name',
        mobilePriority: 'hidden',
        className: 'hidden xl:table-cell',
        render: (_v, c) =>
          c.dnsHostName ? (
            <span className="font-mono text-xs text-[var(--color-text-secondary)]">{c.dnsHostName}</span>
          ) : (
            <span className="text-[var(--color-text-tertiary)]">—</span>
          ),
      },
      {
        key: 'operatingSystem',
        header: 'Operating system',
        mobilePriority: 'hidden',
        sortable: true,
        render: (_v, c) => (
          <span className="text-[var(--color-text-secondary)]">{c.operatingSystem || '—'}</span>
        ),
      },
      {
        key: 'lastLogon',
        header: 'Last logon',
        mobilePriority: 'hidden',
        sortable: true,
        numeric: true,
        render: (_v, c) => (
          <span className="whitespace-nowrap text-sm text-[var(--color-text-secondary)]">
            <DateTime value={c.lastLogon} empty="Never" />
          </span>
        ),
      },
      {
        key: 'enabled',
        header: 'Status',
        mobilePriority: 'hidden',
        sortable: true,
        render: (_v, c) =>
          c.enabled ? (
            <span className="text-[var(--color-text-secondary)]">Enabled</span>
          ) : (
            <StatusBadge status="disabled" />
          ),
      },
      {
        key: 'actions',
        header: '',
        mobilePriority: 'actions',
        align: 'right',
        width: '56px',
        render: (_v, c) => (
          <div className="flex justify-end">
            <DropdownMenu
              align="end"
              aria-label={`Actions for ${c.name}`}
              trigger={
                <IconButton
                  variant="ghost"
                  size="sm"
                  icon={<MoreHorizontal className="h-4 w-4" />}
                  aria-label={`Actions for ${c.name}`}
                />
              }
            >
              <DropdownMenuItem
                icon={<Edit className="h-4 w-4" />}
                onSelect={() => handleEditComputer(c)}
              >
                {can('canManageComputers') ? 'Edit' : 'View'}
              </DropdownMenuItem>
            </DropdownMenu>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [handleEditComputer, can]
  );

  const visibleColumns = useMemo(
    () => filterVisibleColumns(columns),
    [filterVisibleColumns, columns]
  );

  const subtitle = isError && computers.length === 0
    ? 'Directory unavailable'
    : isLoading
      ? 'Loading…'
      : `${totalIsEstimate ? 'At least ' : ''}${totalCount.toLocaleString('en')} computer${totalCount === 1 ? '' : 's'}`;

  return (
    <div>
      <Suspense fallback={null}>
        <ComputerAutoOpener onComputerFetch={handleEditComputer} />
      </Suspense>

      <PageHeader
        title="Computers"
        subtitle={<span className="tabular-nums">{subtitle}</span>}
        actions={
          <>
            <ColumnVisibilityDropdown
              columns={columnDefs}
              visibleKeys={visibleKeys}
              onToggleColumn={toggleColumn}
              onResetToDefault={resetToDefault}
              className="max-md:hidden"
            />
            {canExport && (
              <Button variant="outline" onClick={handleExportCsv} leftIcon={<Download className="h-4 w-4" />}>
                Export CSV
              </Button>
            )}
          </>
        }
      />

      <ListToolbar
        search={<SearchField label="Search computers" value={searchTerm} onChange={setSearchTerm} />}
        selection={
          canExport && selectedRows.length > 0 ? (
            <SelectionBar count={selectedRows.length} onClear={() => setSelectedComputers([])} onInvert={toggleInvertSelection}>
              <SelectionAction onClick={handleExportCsv}>Export</SelectionAction>
            </SelectionBar>
          ) : undefined
        }
      >
        <ResponsiveFilterBar activeCount={[filterStatus !== 'all', filterOS !== 'all'].filter(Boolean).length}>
          <div className={FILTER_ITEM}>
            <label htmlFor="computers-status-filter" className="sr-only">
              Filter by status
            </label>
            <Select
              id="computers-status-filter"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}
              className="w-full"
            >
              <option value="all">All statuses</option>
              <option value="enabled">Enabled</option>
              <option value="disabled">Disabled</option>
            </Select>
          </div>
          <div className={`${FILTER_ITEM} md:max-w-56`}>
            <label htmlFor="computers-os-filter" className="sr-only">
              Filter by operating system
            </label>
            <Select
              id="computers-os-filter"
              value={filterOS}
              onChange={(e) => setFilterOS(e.target.value)}
              className="w-full"
            >
              <option value="all">All operating systems</option>
              <option value="Server">Servers</option>
              <option value="Windows 11">Windows 11</option>
              <option value="Windows 10">Windows 10</option>
            </Select>
          </div>
          {hasActiveFilters && (
            <Button variant="ghost" onClick={resetFilters}>
              Clear filters
            </Button>
          )}
        </ResponsiveFilterBar>
      </ListToolbar>

      <DataTable<Computer>
        columns={visibleColumns}
        data={computers}
        keyExtractor={(row) => row.id}
        isLoading={isLoading && computers.length === 0}
        skeletonRows={8}
        error={isError && computers.length === 0 ? 'Check the connection to the domain controller, then try again.' : null}
        errorTitle="Computers could not be loaded"
        onRetry={() => refetch()}
        emptyMessage={hasActiveFilters ? 'No computers match' : 'No computers yet'}
        emptyDescription={
          hasActiveFilters
            ? 'Change the search, status or operating system.'
            : 'Computer accounts appear here when machines join the domain.'
        }
        emptyAction={hasActiveFilters ? { label: 'Clear filters', onClick: resetFilters } : undefined}
        selectable={canExport}
        selectedIds={selectedIds}
        onSelectRow={toggleComputerSelection}
        onSelectAllRows={toggleSelectAll}
        onSort={handleSort}
        sortKey={sortBy}
        sortDirection={sortOrder}
        mobileLabel="Computers"
      />

      <ListFooter
        ref={loaderRef}
        isLoadingMore={isFetchingNextPage}
        error={
          isError && computers.length > 0
            ? isFetchNextPageError
              ? 'More rows could not be loaded.'
              : 'The list could not be refreshed.'
            : null
        }
        onRetry={() => (isFetchNextPageError ? fetchNextPage() : refetch())}
      />

      <ComputerEditModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingComputer(null);
          clearAutoOpenId();
        }}
        computer={editingComputer}
        onSave={handleSaveComputer}
        readOnly={!can('canManageComputers')}
      />

    </div>
  );
}

export default function ComputersPage() {
  return (
    <Suspense fallback={<ComputersLoading />}>
      <ComputersPageContent />
    </Suspense>
  );
}
