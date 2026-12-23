'use client';

import { Suspense, useCallback, useMemo, useState } from 'react';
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
import GroupInspector from '@/components/groups/GroupInspector';
import { SCOPE_LABELS } from '@/components/groups/group-text';
import NewGroupDialog from '@/components/groups/NewGroupDialog';
import { useGroupRights } from '@/components/groups/useGroupRights';
import { requestLeave, useColumnVisibility, useDialog, useListParams, useOpenObject, useSelection } from '@/hooks';
import { containerPath, errorMessage, fetchGroups, useExport, useGroupList, useOus } from '@/lib/query';
import { matchesId, type GroupListParams, type GroupRow } from '@/lib/types/dto';
import { fetchAll, groupExportColumns } from '@/lib/utils/export';
import { returnFocusToList } from '@/lib/utils/return-focus';
import { GROUP_COLUMN_CHOICES } from './columns';
import GroupsLoading from './loading';
import { useGroupActions } from './useGroupActions';
import { useGroupColumns } from './useGroupColumns';
import { useGroupsSelectionBar } from './useGroupsSelectionBar';

const FILTERS = { type: ['security', 'distribution'], scope: ['global', 'domain_local', 'universal'], ou: null } as const;
const DEFAULT_SORT = { key: 'name', direction: 'asc' } as const;
const TYPES = [
  { value: 'security', label: 'Security' },
  { value: 'distribution', label: 'Distribution' },
] as const;
const SCOPES = [
  { value: 'global', label: SCOPE_LABELS.Global },
  { value: 'domain_local', label: SCOPE_LABELS.DomainLocal },
  { value: 'universal', label: SCOPE_LABELS.Universal },
] as const;

export default function GroupsPage() {
  return (
    <Suspense fallback={<GroupsLoading />}>
      <Groups />
    </Suspense>
  );
}

function Groups() {
  const { addToast } = useToast();
  const rights = useGroupRights();
  const list = useListParams({ filters: FILTERS, defaultSort: DEFAULT_SORT });
  const selection = useSelection(list.key);
  const { id, open, close } = useOpenObject();
  const newGroup = useDialog<true>();
  const ous = useOus();

  const { type, scope, ou } = list.filters;
  const params = useMemo<GroupListParams>(
    () => ({ search: list.search, groupType: type, groupScope: scope, ou, sortBy: list.sort.key, sortOrder: list.sort.direction }),
    [list.search, type, scope, ou, list.sort.key, list.sort.direction]
  );
  const groups = useGroupList(params);

  // The open group
  const [deletedId, setDeletedId] = useState<string | null>(null);
  if (deletedId !== null && id !== deletedId) setDeletedId(null);
  const openId = id === deletedId ? null : id;
  const index = groups.rows.findIndex((row) => matchesId(row, openId));
  const openRow = groups.rows[index];
  const openGroup = (group: GroupRow | undefined) => group && requestLeave(() => open(group.dn));
  /** The open group whose field for a new member takes the focus. */
  const [addTo, setAddTo] = useState<string | null>(null);
  const onAddReady = useCallback(() => setAddTo(null), []);
  const addMembers = (group: GroupRow) => {
    if (matchesId(group, openId)) setAddTo(group.dn);
    else requestLeave(() => {
      open(group.dn);
      setAddTo(group.dn);
    });
  };
  const forget = (dns: string[]) => {
    selection.remove(dns);
    returnFocusToList();
    if (!dns.some((dn) => matchesId({ dn, samAccountName: openRow?.dn === dn ? openRow.samAccountName : undefined }, id))) return;
    // The address changes a moment later, and nobody should read a group that is gone.
    setDeletedId(id);
    close();
  };
  const actions = useGroupActions({ openDn: openRow?.dn, baseDn: ous.data?.baseDn, onAddMembers: addMembers, onDeleted: (group) => forget([group.dn]) });

  // Columns
  const { visibleKeys, toggleColumn, resetToDefault, filterVisibleColumns } = useColumnVisibility({
    storageKey: 'groups-columns',
    columns: GROUP_COLUMN_CHOICES,
  });
  const allColumns = useGroupColumns(rights, actions.run);
  const columns = useMemo(() => filterVisibleColumns(allColumns), [filterVisibleColumns, allColumns]);

  // Selection. "Select all" also holds rows that the list has not loaded.
  const [fetched, setFetched] = useState<GroupRow[]>([]);
  const [isSelectingAll, setIsSelectingAll] = useState(false);
  const selectedGroups = useMemo(() => {
    if (selection.count === 0) return [];
    const known = new Map([...fetched, ...groups.rows].map((group) => [group.id, group]));
    return [...selection.ids].flatMap((dn) => known.get(dn) ?? []);
  }, [selection.ids, selection.count, fetched, groups.rows]);
  const selectAll = async () => {
    setIsSelectingAll(true);
    try {
      const { rows } = await fetchAll((request) => fetchGroups(params, request));
      setFetched(rows);
      selection.set(rows.map((row) => row.id));
    } catch (error) {
      addToast('error', errorMessage(error), { title: 'Not all groups could be selected' });
    } finally {
      setIsSelectingAll(false);
    }
  };

  // Export
  const { exportCsv, isExporting, progress } = useExport('groups');
  const canExport = rights.can('canExport');
  const typeLabel = TYPES.find((option) => option.value === type)?.label;
  const scopeLabel = SCOPES.find((option) => option.value === scope)?.label;
  const filterText = [
    type && `Type: ${typeLabel}`,
    scope && `Scope: ${scopeLabel}`,
    ou && `OU: ${containerPath(ou)}`,
    list.search && `Search: ${list.search}`,
  ].filter(Boolean).join(', ');
  const exportGroups = async (rows?: GroupRow[]) => {
    try {
      const { count, limited } = await exportCsv({
        columns: groupExportColumns,
        filter: rows ? `Selection. ${filterText}` : filterText,
        ...(rows ? { rows } : { fetchPage: (request) => fetchGroups(params, request) }),
      });
      addToast('success', `${limited ? 'The first ' : ''}${count.toLocaleString('en')} ${count === 1 ? 'group' : 'groups'} exported`);
    } catch (error) {
      addToast('error', errorMessage(error), { title: 'No file was written' });
    }
  };

  const bulk = useGroupsSelectionBar({
    selection,
    groups: selectedGroups,
    total: groups.totalIsEstimate ? undefined : groups.total,
    onSelectAll: () => void selectAll(),
    isSelectingAll,
    rights,
    onExport: canExport ? () => void exportGroups(selectedGroups) : undefined,
    isExporting,
    onDeleteOne: (group) => actions.run('delete', group),
    onDeleted: forget,
  });

  const what = [scopeLabel, typeLabel].filter(Boolean).join(' ').toLowerCase();
  const emptyMessage = `No ${what ? `${what} ` : ''}groups${list.search ? ` match “${list.search}”` : ''}${ou ? ` in ${containerPath(ou)}` : ''}`;

  return (
    <>
      <PageHeader
        title="Groups"
        count={groups.isUpdating ? 'Updating…' : groups.countLabel}
        actions={
          rights.can('canCreateGroups') && (
            <Button leftIcon={<Plus className="size-4" aria-hidden="true" />} onClick={() => newGroup.open(true)}>
              New group
            </Button>
          )
        }
      />
      <ListToolbar
        search={<SearchField label="Search groups" placeholder="Name or description" value={list.searchText} onChange={list.setSearchText} />}
        selection={selection.count > 0 && bulk.bar}
        actions={
          <>
            <ColumnVisibilityDropdown columns={GROUP_COLUMN_CHOICES} visibleKeys={visibleKeys} onToggleColumn={toggleColumn} onResetToDefault={resetToDefault} />
            {canExport && (
              <Tooltip content={progress ? `${progress.loaded.toLocaleString('en')} of ${progress.total.toLocaleString('en')}` : 'Export CSV'}>
                <IconButton variant="ghost" icon={<Download aria-hidden="true" />} aria-label="Export CSV" isLoading={isExporting} onClick={() => void exportGroups()} />
              </Tooltip>
            )}
          </>
        }
      >
        <FilterButton label="Type" options={TYPES} value={type} onChange={(value) => list.setFilter('type', value)} />
        <FilterButton label="Scope" options={SCOPES} value={scope} onChange={(value) => list.setFilter('scope', value)} />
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
        label="Groups"
        columns={columns}
        data={groups.rows}
        keyExtractor={(group) => group.id}
        rowLabel={(group) => group.name}
        openId={openRow?.id ?? null}
        onRowClick={openGroup}
        selection={rights.can('canBulkOperations') ? selection : undefined}
        onSort={list.setSort}
        sortKey={list.sort.key}
        sortDirection={list.sort.direction}
        isLoading={groups.isLoading}
        isUpdating={groups.isUpdating}
        error={groups.failed === 'list' ? errorMessage(groups.error) : null}
        errorTitle="Groups could not be loaded"
        onRetry={groups.retry}
        emptyMessage={emptyMessage}
        emptyAction={list.isFiltered ? { label: 'Clear filters', onClick: list.clear } : undefined}
      />
      <InfiniteListFooter list={groups} what="groups" />

      <GroupInspector
        id={openId}
        row={openRow}
        onClose={close}
        onPrevious={index > 0 ? () => openGroup(groups.rows[index - 1]) : undefined}
        onNext={index >= 0 && index < groups.rows.length - 1 ? () => openGroup(groups.rows[index + 1]) : undefined}
        rights={rights}
        onAction={actions.run}
        running={actions.running}
        addTo={addTo}
        onAddReady={onAddReady}
      />
      {actions.dialogs}
      {bulk.dialogs}
      {newGroup.item && (
        <NewGroupDialog
          key={newGroup.key}
          isOpen={newGroup.isOpen}
          onClose={newGroup.close}
          ou={ou}
          onCreated={rights.can('canManageSecurityGroups') ? addMembers : openGroup}
        />
      )}
    </>
  );
}
