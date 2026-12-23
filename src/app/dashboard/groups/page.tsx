'use client';

import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  Suspense,
} from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import {
  Plus,
  Download,
  MoreHorizontal,
  Edit,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Button,
  Select,
  IconButton,
  useToast,
  ConfirmModal,
  PageHeader,
  ResponsiveFilterBar,
  FILTER_ITEM,
  ListFooter,
  ListToolbar,
  SearchField,
  SelectionAction,
  SelectionBar,
  DataTable,
  type TableColumn,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  ColumnVisibilityDropdown,
  Tier0Badge,
} from '../../../components/ui';
import { useColumnVisibility, type ColumnDefinition } from '@/hooks';
import dynamic from 'next/dynamic';
import OUTreeDropdown from '../../../components/ui/OUTreeDropdown';
import { exportToCSV, groupExportColumns, generateFilename } from '../../../lib/utils/export';
import { useInfiniteGroups, queryKeys } from '@/lib/query';
import { useQueryClient } from '@tanstack/react-query';
import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import { needsTypedName } from '@/lib/utils/confirmation';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { memberCount, toGroupRow, type Group } from './group-row';
import GroupsLoading from './loading';

const GroupEditModal = dynamic(() => import('./GroupEditModal'), { ssr: false });

const GROUP_AVAILABLE_COLUMNS: ColumnDefinition[] = [
  { key: 'name', label: 'Name', required: true },
  { key: 'groupType', label: 'Type' },
  { key: 'groupScope', label: 'Scope' },
  { key: 'members', label: 'Members' },
  { key: 'actions', label: 'Actions', required: true },
];



interface OU {
  dn: string;
  name: string;
}

function GroupAutoOpener({ onGroupFetch }: { onGroupFetch: (group: Group) => void }) {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');

  useEffect(() => {
    if (id) {
      csrfFetch(`/api/groups/${encodeURIComponent(id)}`)
        .then((res) => {
          if (!res.ok) throw new Error('Group not found');
          return res.json();
        })
        .then((group) => {
          if (group && !group.error) {
            onGroupFetch(toGroupRow(group));
          }
        })
        .catch((err) => {
          console.error('Failed to auto-open group:', err);
        });
    }
  }, [id, onGroupFetch]);

  return null;
}

const scopeLabel = (scope: Group['groupScope']) =>
  scope === 'DomainLocal' ? 'Domain local' : scope;

const memberText = (group: Group) =>
  `${memberCount(group)} member${group.members.length === 1 ? '' : 's'}`;

function GroupsPageContent() {
  const { addToast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { can, isAdmin } = usePermissions();
  const canDelete = can('canDeleteGroups');
  const canBulkDelete = canDelete && can('canBulkOperations');
  const canExport = can('canExport');

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [isNewGroup, setIsNewGroup] = useState(false);
  const [initialEditTab, setInitialEditTab] = useState<'general' | 'members' | 'managedBy'>(
    'general'
  );

  const [groupTypeFilter, setGroupTypeFilter] = useState<'all' | 'security' | 'distribution'>(
    'all'
  );
  const [groupScopeFilter, setGroupScopeFilter] = useState<
    'all' | 'global' | 'universal' | 'domain_local'
  >('all');

  // Sorting state — column header sort, server-driven via query key.
  const [sortBy, setSortBy] = useState<
    'name' | 'groupType' | 'groupScope' | 'members' | 'whenCreated' | 'whenChanged'
  >('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const [ous, setOus] = useState<OU[]>([]);
  const [selectedOU, setSelectedOU] = useState<string>('');

  const [debouncedSearch, setDebouncedSearch] = useState('');
  const observer = useRef<IntersectionObserver | null>(null);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    variant?: 'danger' | 'warning' | 'primary';
    confirmText?: string;
    requireTypedConfirmation?: string;
    typedConfirmationPrompt?: string;
    onConfirm: () => void;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  const closeConfirmModal = useCallback(() => {
    setConfirmModal((c) => ({ ...c, isOpen: false, requireTypedConfirmation: undefined, typedConfirmationPrompt: undefined }));
  }, []);

  async function loadOUs() {
    try {
      const response = await csrfFetch('/api/ous');
      if (response.ok) {
        const data = await response.json();
        setOus(data.items || []);
      }
    } catch (error) {
      console.error('Failed to load OUs:', error);
    }
  }

  useEffect(() => {
    loadOUs();
  }, []);

  useEffect(() => {
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    searchTimeoutRef.current = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 500);
    return () => {
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, [searchTerm]);

  const serverSortBy = useMemo(() => {
    if (sortBy === 'name') return 'cn';
    return sortBy;
  }, [sortBy]);

  const groupsParams = useMemo(
    () => ({
      pageSize: 20,
      sortOrder,
      sortBy: serverSortBy,
      ...(selectedOU ? { ou: selectedOU } : {}),
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(groupTypeFilter !== 'all' ? { groupType: groupTypeFilter } : {}),
    }),
    [serverSortBy, sortOrder, selectedOU, debouncedSearch, groupTypeFilter]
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
  } = useInfiniteGroups(groupsParams);

  const rawGroups = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);

  const groups = useMemo<Group[]>(() => rawGroups.map(toGroupRow), [rawGroups]);

  // Progressive loading: freshest page has the best-known total; estimate → "At least N".
  const lastPage = data?.pages[data.pages.length - 1];
  const total = lastPage?.total ?? 0;
  const totalIsEstimate = Boolean(lastPage?.totalIsEstimate);

  // Infinite scroll: ref attached to the row sentinel
  const lastGroupElementRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (isLoading) return;
      if (observer.current) observer.current.disconnect();
      observer.current = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage && !isError) {
          fetchNextPage();
        }
      });
      if (node) observer.current.observe(node);
    },
    [isLoading, hasNextPage, isFetchingNextPage, isError, fetchNextPage]
  );

  const {
    visibleKeys,
    toggleColumn,
    resetToDefault,
    filterVisibleColumns,
    columns: columnDefs,
  } = useColumnVisibility({
    storageKey: 'groups-table-columns-v2',
    columns: GROUP_AVAILABLE_COLUMNS,
  });

  // Client-side scope filter — backend doesn't accept groupScope
  const filteredGroups = useMemo(() => {
    const scopeMap: Record<typeof groupScopeFilter, Group['groupScope'] | null> = {
      all: null,
      global: 'Global',
      universal: 'Universal',
      domain_local: 'DomainLocal',
    };
    const scopeMatch = scopeMap[groupScopeFilter];
    if (!scopeMatch) return groups;
    return groups.filter((g) => g.groupScope === scopeMatch);
  }, [groups, groupScopeFilter]);

  // The scope filter only sees loaded pages, so read on until it has a screenful or the list ends.
  const scopeFiltered = groupScopeFilter !== 'all';
  const wantsMore = scopeFiltered && Boolean(hasNextPage) && !isError && filteredGroups.length < 20;
  useEffect(() => {
    if (wantsMore && !isFetchingNextPage) fetchNextPage();
  }, [wantsMore, isFetchingNextPage, fetchNextPage]);

  useEffect(() => {
    setSelectedGroups([]);
  }, [searchTerm, debouncedSearch, groupTypeFilter, groupScopeFilter, selectedOU]);

  // Bulk actions act on this, so a row that is no longer shown can never be included.
  const selectedRows = useMemo(
    () => filteredGroups.filter((g) => selectedGroups.includes(g.id)),
    [filteredGroups, selectedGroups]
  );
  const selectedIds = useMemo(() => selectedRows.map((g) => g.id), [selectedRows]);

  const toggleGroupSelection = useCallback((id: string) => {
    setSelectedGroups((prev) =>
      prev.includes(id) ? prev.filter((gid) => gid !== id) : [...prev, id]
    );
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedGroups((prev) =>
      filteredGroups.every((g) => prev.includes(g.id)) ? [] : filteredGroups.map((g) => g.id)
    );
  }, [filteredGroups]);

  const toggleInvertSelection = useCallback(() => {
    setSelectedGroups((prev) => {
      const current = new Set(prev);
      return filteredGroups.filter((g) => !current.has(g.id)).map((g) => g.id);
    });
  }, [filteredGroups]);

  const openEditor = useCallback(
    (group: Group, tab: 'general' | 'members' | 'managedBy' = 'general') => {
      setEditingGroup(group);
      setIsNewGroup(false);
      setInitialEditTab(tab);
      setIsEditModalOpen(true);
    },
    []
  );

  const editRequest = useRef(0);

  // A list row holds at most the first 1500 members, so the editor loads the whole group first.
  const handleEditGroup = useCallback(
    async (row: Group, tab: 'general' | 'members' | 'managedBy' = 'general') => {
      const request = ++editRequest.current;
      try {
        const res = await csrfFetch(`/api/groups/${encodeURIComponent(row.id)}`);
        if (!res.ok) throw new Error(await parseErrorResponse(res, 'Unable to load the group. Try again.'));
        const group = toGroupRow(await res.json());
        if (request === editRequest.current) openEditor(group, tab);
      } catch (err) {
        addToast('error', err instanceof Error ? err.message : 'Unable to load the group. Try again.');
      }
    },
    [openEditor, addToast]
  );

  const clearAutoOpenId = useCallback(() => {
    if (searchParams.has('id')) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('id');
      const newQuery = params.toString() ? `?${params.toString()}` : '';
      router.replace(`${pathname}${newQuery}`, { scroll: false });
    }
  }, [searchParams, pathname, router]);

  const handleCreateGroup = () => {
    // A group that is still loading must not replace the new-group form.
    editRequest.current++;
    setEditingGroup(null);
    setIsNewGroup(true);
    setInitialEditTab('general');
    setIsEditModalOpen(true);
  };

  const handleSaveGroup = (_group: Group, warnings: string[] = []) => {
    if (warnings.length > 0) {
      addToast('warning', `Group saved, but: ${warnings.join('; ')}`, { isPersistent: true });
    } else {
      addToast('success', 'Group saved');
    }
    queryClient.invalidateQueries({ queryKey: queryKeys.groups.all });
    setIsEditModalOpen(false);
    setEditingGroup(null);
  };

  const handleDeleteGroup = (group: Group, isTier0 = isTierZeroGroup(group.name || group.cn)): void => {
    setConfirmModal({
      isOpen: true,
      title: isTier0 ? 'Delete Tier-0 group?' : 'Delete group?',
      message: isTier0 ? (
        <div className="space-y-2">
          <p className="font-medium text-[var(--color-tint-error-text)]">
            This group controls the domain or a domain controller.
          </p>
          <p>
            Deleting <strong>{group.name}</strong> can break the administration of the domain. This can&apos;t be undone.
          </p>
        </div>
      ) : (
        `This will permanently delete "${group.name}". This can't be undone.`
      ),
      variant: 'danger',
      confirmText: isTier0 ? 'Delete Tier-0 group' : 'Delete group',
      requireTypedConfirmation: isTier0 ? group.name : undefined,
      onConfirm: async () => {
        closeConfirmModal();
        try {
          const res = await csrfFetch(`/api/groups/${encodeURIComponent(group.id)}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ confirm: true, confirmName: isTier0 ? group.name : undefined }),
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            if (!isTier0 && needsTypedName(body?.error)) {
              handleDeleteGroup(group, true);
              return;
            }
            addToast('error', body?.error || 'Unable to delete group. Try again.');
            return;
          }
          addToast('success', `Group ${group.name} deleted`);
          queryClient.invalidateQueries({ queryKey: queryKeys.groups.all });
        } catch (err) {
          addToast('error', err instanceof Error ? err.message : 'Unable to delete group. Try again.');
        }
      },
    });
  };

  const handleBulkDelete = () => {
    if (selectedRows.length === 1) return handleDeleteGroup(selectedRows[0]);
    const ids = selectedIds.slice();
    const names = selectedRows.map((g) => g.name);
    const tier0Selected = selectedRows.filter((g) => isTierZeroGroup(g.name || g.cn));

    if (tier0Selected.length > 0) {
      addToast(
        'error',
        `Cannot delete in bulk: selection contains ${tier0Selected.length} Tier-0 protected group(s). Tier-0 groups must be managed individually.`
      );
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: `Delete ${ids.length} group${ids.length === 1 ? '' : 's'}?`,
      message: (
        <div className="space-y-2">
          <p>This will permanently delete these groups. This can&apos;t be undone.</p>
          <ul className="max-h-40 list-disc overflow-y-auto ps-5">
            {names.map((name, i) => (
              <li key={ids[i]}>{name}</li>
            ))}
          </ul>
        </div>
      ),
      variant: 'danger',
      confirmText: 'Delete groups',
      onConfirm: async () => {
        closeConfirmModal();
        try {
          const res = await csrfFetch('/api/groups/bulk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete', ids, confirm: true }),
          });
          if (res.ok) {
            const data = await res.json();
            const ok = data.summary?.success ?? 0;
            const failed = (data.results ?? []).filter((r: { success: boolean }) => !r.success);
            if (failed.length === 0) addToast('success', `Deleted ${ok} group${ok === 1 ? '' : 's'}`);
            else {
              const reasons = failed
                .map((r: { group?: string; id?: string; dn?: string; error?: string }) => {
                  const dn = r.group || r.dn || r.id || '';
                  return `${names[ids.indexOf(dn)] || dn}: ${r.error || 'failed'}`;
                })
                .join('; ');
              addToast('error', `Deleted ${ok}, failed ${failed.length}. ${reasons}`);
            }
          } else {
            const err = await res.json().catch(() => ({}));
            addToast('error', err?.error || 'Unable to delete groups');
          }
          queryClient.invalidateQueries({ queryKey: queryKeys.groups.all });
          setSelectedGroups([]);
        } catch (err: any) {
          addToast('error', err?.message || 'Unable to delete groups');
        }
      },
    });
  };

  const handleExport = () => {
    const dataToExport = selectedRows.length > 0 ? selectedRows : filteredGroups;
    exportToCSV({
      filename: generateFilename('groups_export'),
      columns: groupExportColumns,
      data: dataToExport,
    });
  };

  const handleSort = (key: string, direction: 'asc' | 'desc') => {
    setSortBy(key as typeof sortBy);
    setSortOrder(direction);
  };

  const hasActiveFilters =
    Boolean(searchTerm) ||
    groupTypeFilter !== 'all' ||
    groupScopeFilter !== 'all' ||
    Boolean(selectedOU);

  const resetFilters = useCallback(() => {
    setSearchTerm('');
    setGroupTypeFilter('all');
    setGroupScopeFilter('all');
    setSelectedOU('');
  }, []);

  const columns = useMemo<TableColumn<Group>[]>(
    () => [
      {
        key: 'name',
        header: 'Name',
        mobilePriority: 'primary',
        sortable: true,
        render: (_v, group) => {
          const isTier0 = isTierZeroGroup(group.name || group.cn);
          const showSam = group.samAccountName && group.samAccountName !== group.name;
          return (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <button
                  type="button"
                  onClick={() => handleEditGroup(group, 'general')}
                  className="min-h-6 min-w-0 break-words text-left text-sm font-medium text-[var(--color-text-primary)] hover:text-[var(--color-text-link-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] focus-visible:rounded-[var(--radius-sm)]"
                >
                  {group.name}
                </button>
                {showSam && (
                  <span className="font-mono text-xs text-[var(--color-text-secondary)]" title="sAMAccountName">
                    {group.samAccountName}
                  </span>
                )}
                {isTier0 && <Tier0Badge size="xs" />}
              </div>
              {group.description && (
                <p className="line-clamp-1 max-w-[70ch] text-xs font-normal text-[var(--color-text-tertiary)]" title={group.description}>
                  {group.description}
                </p>
              )}
              <p className="text-xs font-normal text-[var(--color-text-secondary)] tabular-nums md:hidden">
                {group.groupType} · {scopeLabel(group.groupScope)} · {memberText(group)}
              </p>
            </div>
          );
        },
      },
      {
        key: 'groupType',
        header: 'Type',
        mobilePriority: 'hidden',
        sortable: true,
        width: '110px',
        render: (_v, group) => (
          <span className="whitespace-nowrap text-[var(--color-text-secondary)]">{group.groupType}</span>
        ),
      },
      {
        key: 'groupScope',
        header: 'Scope',
        mobilePriority: 'hidden',
        sortable: true,
        width: '130px',
        render: (_v, group) => (
          <span className="whitespace-nowrap text-[var(--color-text-secondary)]">{scopeLabel(group.groupScope)}</span>
        ),
      },
      {
        key: 'members',
        header: 'Members',
        mobilePriority: 'hidden',
        align: 'right',
        numeric: true,
        sortable: true,
        width: '96px',
        render: (_v, group) => (
          <button
            type="button"
            onClick={() => handleEditGroup(group, 'members')}
            aria-label={`View and manage ${memberCount(group)} members for ${group.name}`}
            className="inline-flex min-h-7 min-w-7 items-center justify-end tabular-nums text-sm text-[var(--color-text-link)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] focus-visible:rounded-[var(--radius-sm)]"
          >
            {memberCount(group)}
          </button>
        ),
      },
      {
        key: 'actions',
        header: '',
        mobilePriority: 'actions',
        align: 'right',
        width: '56px',
        render: (_v, group) => (
          <div className="flex justify-end">
            <DropdownMenu
              align="end"
              aria-label={`Actions for ${group.name}`}
              trigger={
                <IconButton
                  variant="ghost"
                  size="sm"
                  icon={<MoreHorizontal className="h-4 w-4" />}
                  aria-label={`Actions for ${group.name}`}
                />
              }
            >
              <DropdownMenuItem
                icon={<Edit className="h-4 w-4" />}
                onSelect={() => handleEditGroup(group, 'general')}
              >
                {can('canEditGroups') ? 'Edit' : 'View'}
              </DropdownMenuItem>
              <DropdownMenuItem
                icon={<Users className="h-4 w-4" />}
                onSelect={() => handleEditGroup(group, 'members')}
              >
                View members
              </DropdownMenuItem>
              {canDelete && (
              <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="danger"
                icon={<Trash2 className="h-4 w-4" />}
                onSelect={() => handleDeleteGroup(group)}
              >
                Delete
              </DropdownMenuItem>
              </>
              )}
            </DropdownMenu>
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [handleEditGroup, can, canDelete]
  );

  const visibleColumns = useMemo(
    () => filterVisibleColumns(columns),
    [filterVisibleColumns, columns]
  );

  // Under the client-side scope filter the server total counts the wrong thing.
  const shownTotal = scopeFiltered ? filteredGroups.length : total;
  const isLowerBound = scopeFiltered ? Boolean(hasNextPage) : totalIsEstimate;
  const subtitle = isError && filteredGroups.length === 0
    ? 'Directory unavailable'
    : isLoading || (wantsMore && filteredGroups.length === 0)
      ? 'Loading…'
      : `${isLowerBound ? 'At least ' : ''}${shownTotal.toLocaleString('en')} group${shownTotal === 1 ? '' : 's'}`;

  return (
    <div>
      <Suspense fallback={null}>
        <GroupAutoOpener onGroupFetch={openEditor} />
      </Suspense>

      <PageHeader
        title="Groups"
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
              <Button
                variant="outline"
                onClick={handleExport}
                leftIcon={<Download className="h-4 w-4" />}
                // A phone has room for one button: there, select rows to export them.
                className="max-md:hidden"
              >
                Export CSV
              </Button>
            )}
            {can('canCreateGroups') && (
              <Button onClick={handleCreateGroup} leftIcon={<Plus className="h-4 w-4" />}>
                New group
              </Button>
            )}
          </>
        }
      />

      <ListToolbar
        search={<SearchField label="Search groups" value={searchTerm} onChange={setSearchTerm} />}
        selection={
          (canBulkDelete || canExport) && selectedRows.length > 0 ? (
            <SelectionBar count={selectedRows.length} onClear={() => setSelectedGroups([])} onInvert={toggleInvertSelection}>
              {canExport && <SelectionAction onClick={handleExport}>Export</SelectionAction>}
              {canBulkDelete && <SelectionAction danger onClick={handleBulkDelete}>Delete</SelectionAction>}
            </SelectionBar>
          ) : undefined
        }
      >
        <ResponsiveFilterBar
          activeCount={[
            groupTypeFilter !== 'all',
            groupScopeFilter !== 'all',
            Boolean(selectedOU),
          ].filter(Boolean).length}
        >
          <div className={FILTER_ITEM}>
            <label htmlFor="groups-type-filter" className="sr-only">
              Filter by type
            </label>
            <Select
              id="groups-type-filter"
              value={groupTypeFilter}
              onChange={(e) => setGroupTypeFilter(e.target.value as typeof groupTypeFilter)}
              className="w-full"
            >
              <option value="all">All types</option>
              <option value="security">Security</option>
              <option value="distribution">Distribution</option>
            </Select>
          </div>
          <div className={FILTER_ITEM}>
            <label htmlFor="groups-scope-filter" className="sr-only">
              Filter by scope
            </label>
            <Select
              id="groups-scope-filter"
              value={groupScopeFilter}
              onChange={(e) => setGroupScopeFilter(e.target.value as typeof groupScopeFilter)}
              className="w-full"
            >
              <option value="all">All scopes</option>
              <option value="global">Global</option>
              <option value="universal">Universal</option>
              <option value="domain_local">Domain local</option>
            </Select>
          </div>
          <div className={FILTER_ITEM}>
            <label htmlFor="groups-ou-filter" className="sr-only">
              Filter by organizational unit
            </label>
            <OUTreeDropdown
              ous={ous}
              value={selectedOU}
              onChange={setSelectedOU}
              placeholder="All OUs"
            />
          </div>
          {hasActiveFilters && (
            <Button variant="ghost" onClick={resetFilters}>
              Clear filters
            </Button>
          )}
        </ResponsiveFilterBar>
      </ListToolbar>

      <DataTable<Group>
        columns={visibleColumns}
        data={filteredGroups}
        keyExtractor={(row) => row.id}
        isLoading={(isLoading || wantsMore) && filteredGroups.length === 0}
        skeletonRows={8}
        error={isError && filteredGroups.length === 0 ? 'Check the connection to the domain controller, then try again.' : null}
        errorTitle="Groups could not be loaded"
        onRetry={() => refetch()}
        emptyMessage={hasActiveFilters ? 'No groups match' : 'No groups yet'}
        emptyDescription={
          hasActiveFilters
            ? 'Change the search, type, scope or OU.'
            : 'Security and distribution groups of the domain are listed here.'
        }
        emptyAction={hasActiveFilters ? { label: 'Clear filters', onClick: resetFilters } : undefined}
        selectable={canBulkDelete || canExport}
        selectedIds={selectedIds}
        onSelectRow={toggleGroupSelection}
        onSelectAllRows={toggleSelectAll}
        onSort={handleSort}
        sortKey={sortBy}
        sortDirection={sortOrder}
        mobileLabel="Groups"
      />

      <ListFooter
        ref={lastGroupElementRef}
        isLoadingMore={isFetchingNextPage}
        error={
          isError && filteredGroups.length > 0
            ? isFetchNextPageError
              ? 'More rows could not be loaded.'
              : 'The list could not be refreshed.'
            : null
        }
        onRetry={() => (isFetchNextPageError ? fetchNextPage() : refetch())}
      />

      <GroupEditModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingGroup(null);
          clearAutoOpenId();
        }}
        group={editingGroup}
        onSave={handleSaveGroup}
        isNew={isNewGroup}
        initialTab={initialEditTab}
        readOnly={
          !isNewGroup &&
          (!can('canEditGroups') ||
            (!isAdmin && Boolean(editingGroup && isTierZeroGroup(editingGroup.name || editingGroup.cn))))
        }
        canManageMembers={can('canManageSecurityGroups')}
      />

      <ConfirmModal
        isOpen={confirmModal.isOpen}
        onClose={closeConfirmModal}
        onConfirm={confirmModal.onConfirm}
        title={confirmModal.title}
        message={confirmModal.message}
        variant={confirmModal.variant}
        confirmText={confirmModal.confirmText}
        requireTypedConfirmation={confirmModal.requireTypedConfirmation}
        typedConfirmationPrompt={confirmModal.typedConfirmationPrompt}
      />
    </div>
  );
}

export default function GroupsPage() {
  return (
    <Suspense fallback={<GroupsLoading />}>
      <GroupsPageContent />
    </Suspense>
  );
}
