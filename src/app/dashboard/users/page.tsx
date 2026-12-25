'use client';

import { Suspense, useMemo, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import {
  Button,
  ColumnVisibilityDropdown,
  DataTable,
  FilterButton,
  IconButton,
  InfiniteListFooter,
  ListToolbar,
  OUTreePanel,
  PageHeader,
  SearchField,
  Tooltip,
  useToast,
} from '@/components/ui';
import NewUserDialog from '@/components/users/NewUserDialog';
import UserInspector from '@/components/users/UserInspector';
import { useUserRights } from '@/components/users/useUserRights';
import { requestLeave, useColumnVisibility, useDialog, useListParams, useOpenObject, useSelection } from '@/hooks';
import { containerPath, errorMessage, fetchUsers, useExport, useOus, useUserList } from '@/lib/query';
import { matchesId, type UserListParams, type UserRow } from '@/lib/types/dto';
import { fetchAll, userExportColumns } from '@/lib/utils/export';
import { returnFocusToList } from '@/lib/utils/return-focus';
import { USER_COLUMN_CHOICES } from './columns';
import UsersLoading from './loading';
import { useActionFromAddress } from './useActionFromAddress';
import { useUserActions } from './useUserActions';
import { useUserColumns } from './useUserColumns';
import { useUsersSelectionBar } from './useUsersSelectionBar';

const FILTERS = { status: ['active', 'locked', 'expired', 'disabled', 'enabled'], ou: null } as const;
const DEFAULT_SORT = { key: 'displayName', direction: 'asc' } as const;
const STATUS = [
  { value: 'active', label: 'Enabled' },
  { value: 'locked', label: 'Locked' },
  { value: 'expired', label: 'Expired' },
  { value: 'disabled', label: 'Disabled' },
] as const;
/** The number "Enabled users" on the home page, which also holds the locked and expired ones. The menu offers it only while it is set. */
const ALL_ENABLED = { value: 'enabled', label: 'All enabled' } as const;

export default function UsersPage() {
  return (
    <Suspense fallback={<UsersLoading />}>
      <Users />
    </Suspense>
  );
}

function Users() {
  const { addToast } = useToast();
  const rights = useUserRights();
  const list = useListParams({ filters: FILTERS, defaultSort: DEFAULT_SORT });
  const selection = useSelection(list.key);
  const { id, open, close } = useOpenObject();
  const newUser = useDialog<true>();
  const ous = useOus();

  const { status, ou } = list.filters;
  const statusOptions = status === 'enabled' ? [...STATUS, ALL_ENABLED] : STATUS;
  const statusLabel = statusOptions.find((option) => option.value === status)?.label;
  const params = useMemo<UserListParams>(
    () => ({
      search: list.search,
      ...(status === 'enabled' ? { enabled: true } : { status }),
      ou,
      sortBy: list.sort.key,
      sortOrder: list.sort.direction,
    }),
    [list.search, status, ou, list.sort.key, list.sort.direction]
  );
  const users = useUserList(params);

  // The open account
  const [deletedId, setDeletedId] = useState<string | null>(null);
  if (deletedId !== null && id !== deletedId) setDeletedId(null);
  const openId = id === deletedId ? null : id;
  const index = users.rows.findIndex((row) => matchesId(row, openId));
  const openRow = users.rows[index];
  const openUser = (user: UserRow | undefined) => user && requestLeave(() => open(user.samAccountName));
  const actions = useUserActions({
    openDn: openRow?.dn,
    onDeleted: (user) => {
      selection.remove([user.dn]);
      returnFocusToList();
      if (!matchesId(user, id)) return;
      // The address changes a moment later, and nobody should read an account that is gone.
      setDeletedId(id);
      close();
    },
    onMoved: (user) => {
      selection.remove([user.dn]);
      // A logon name outlives the move, a DN does not.
      if (id?.includes('=') && matchesId(user, id)) open(user.samAccountName);
    },
  });
  useActionFromAddress(id, rights, actions.run);

  // Columns
  const { visibleKeys, toggleColumn, resetToDefault, filterVisibleColumns } = useColumnVisibility({
    storageKey: 'users-columns',
    columns: USER_COLUMN_CHOICES,
  });
  const allColumns = useUserColumns(rights, actions.run);
  const columns = useMemo(() => filterVisibleColumns(allColumns), [filterVisibleColumns, allColumns]);

  // Selection. "Select all" also holds rows that the list has not loaded.
  const [fetched, setFetched] = useState<UserRow[]>([]);
  const [isSelectingAll, setIsSelectingAll] = useState(false);
  const selectedUsers = useMemo(() => {
    if (selection.count === 0) return [];
    const known = new Map([...fetched, ...users.rows].map((user) => [user.id, user]));
    return [...selection.ids].flatMap((dn) => known.get(dn) ?? []);
  }, [selection.ids, selection.count, fetched, users.rows]);
  const selectAll = async () => {
    setIsSelectingAll(true);
    try {
      const { rows } = await fetchAll((request) => fetchUsers(params, request));
      setFetched(rows);
      selection.set(rows.map((row) => row.id));
    } catch (error) {
      addToast('error', errorMessage(error), { title: 'Not all users could be selected' });
    } finally {
      setIsSelectingAll(false);
    }
  };

  // Export
  const { exportCsv, isExporting, progress } = useExport('users');
  const canExport = rights.can('canExport');
  const filterText = [
    status && `Status: ${statusLabel}`,
    ou && `OU: ${containerPath(ou)}`,
    list.search && `Search: ${list.search}`,
  ].filter(Boolean).join(', ');
  const exportUsers = async (rows?: UserRow[]) => {
    try {
      const { count, limited } = await exportCsv({
        columns: userExportColumns,
        filter: rows ? `Selection. ${filterText}` : filterText,
        ...(rows ? { rows } : { fetchPage: (request) => fetchUsers(params, request) }),
      });
      addToast('success', `${limited ? 'The first ' : ''}${count.toLocaleString('en')} ${count === 1 ? 'user' : 'users'} exported`);
    } catch (error) {
      addToast('error', errorMessage(error), { title: 'No file was written' });
    }
  };

  const bulk = useUsersSelectionBar({
    selection,
    users: selectedUsers,
    total: users.totalIsEstimate ? undefined : users.total,
    onSelectAll: () => void selectAll(),
    isSelectingAll,
    rights,
    onExport: canExport ? () => void exportUsers(selectedUsers) : undefined,
    isExporting,
    onDeleteOne: (user) => actions.run('delete', user),
  });

  const what = status === 'enabled' ? 'enabled users' : status ? `${statusLabel!.toLowerCase()} users` : 'users';
  const emptyMessage = `No ${what}${list.search ? ` match “${list.search}”` : ''}${ou ? ` in ${containerPath(ou)}` : ''}`;

  return (
    <>
      <PageHeader
        title="Users"
        count={users.isUpdating ? 'Updating…' : users.countLabel}
        actions={
          rights.can('canCreateUsers') && (
            <Button leftIcon={<Plus className="size-4" aria-hidden="true" />} onClick={() => newUser.open(true)}>
              New user
            </Button>
          )
        }
      />
      <ListToolbar
        search={<SearchField label="Search users" placeholder="Name, username or email" value={list.searchText} onChange={list.setSearchText} />}
        selection={selectedUsers.length > 0 && bulk.bar}
        actions={
          <>
            <ColumnVisibilityDropdown columns={USER_COLUMN_CHOICES} visibleKeys={visibleKeys} onToggleColumn={toggleColumn} onResetToDefault={resetToDefault} />
            {canExport && (
              <Tooltip content={progress ? `${progress.loaded.toLocaleString('en')} of ${progress.total.toLocaleString('en')}` : 'Export CSV'}>
                <IconButton variant="ghost" icon={<Download aria-hidden="true" />} aria-label="Export CSV" isLoading={isExporting} onClick={() => void exportUsers()} />
              </Tooltip>
            )}
          </>
        }
      >
        <FilterButton label="Status" options={statusOptions} value={status} onChange={(value) => list.setFilter('status', value)} />
        <FilterButton label="OU" valueLabel={ou && containerPath(ou)} onClear={() => list.setFilter('ou', undefined)}>
          {(done) => (
            <OUTreePanel
              ous={ous.data?.ous ?? []}
              isLoading={ous.isLoading}
              value={ou}
              clearLabel="All OUs"
              onSelect={(dn) => {
                list.setFilter('ou', dn || undefined);
                done();
              }}
            />
          )}
        </FilterButton>
      </ListToolbar>

      <DataTable
        label="Users"
        columns={columns}
        data={users.rows}
        keyExtractor={(user) => user.id}
        rowLabel={(user) => user.name}
        openId={openRow?.id ?? null}
        onRowClick={openUser}
        selection={rights.can('canBulkOperations') ? selection : undefined}
        onSort={list.setSort}
        sortKey={list.sort.key}
        sortDirection={list.sort.direction}
        isLoading={users.isLoading}
        isUpdating={users.isUpdating}
        error={users.failed === 'list' ? errorMessage(users.error) : null}
        errorTitle="Users could not be loaded"
        onRetry={users.retry}
        emptyMessage={emptyMessage}
        emptyAction={list.isFiltered ? { label: 'Clear filters', onClick: list.clear } : undefined}
      />
      <InfiniteListFooter list={users} what="users" />

      <UserInspector
        id={openId}
        row={openRow}
        onClose={close}
        onPrevious={index > 0 ? () => openUser(users.rows[index - 1]) : undefined}
        onNext={index >= 0 && index < users.rows.length - 1 ? () => openUser(users.rows[index + 1]) : undefined}
        rights={rights}
        onAction={actions.run}
        running={actions.running}
        failure={actions.failure}
      />
      {actions.dialogs}
      {bulk.dialogs}
      {newUser.item && (
        <NewUserDialog
          key={newUser.key}
          isOpen={newUser.isOpen}
          onClose={newUser.close}
          ou={ou}
          canSetGroups={rights.can('canManageSecurityGroups')}
          onOpenUser={(name) => requestLeave(() => open(name))}
        />
      )}
    </>
  );
}
