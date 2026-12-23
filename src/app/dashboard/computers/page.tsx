'use client';

import { Suspense, useCallback, useMemo } from 'react';
import { Download } from 'lucide-react';
import ComputerInspector from '@/components/computers/ComputerInspector';
import { useComputerRights } from '@/components/computers/useComputerRights';
import {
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
} from '@/components/ui';
import { useColumnVisibility, useListParams, useSelection } from '@/hooks';
import { useOpenRow } from '@/hooks/useOpenRow';
import { useWholeList } from '@/hooks/useWholeList';
import { containerPath, errorMessage, fetchComputers, useComputer, useComputerList, useOus, type PageRequest } from '@/lib/query';
import type { ComputerListParams, ComputerRow } from '@/lib/types/dto';
import { computerExportColumns } from '@/lib/utils/export';
import { returnFocusToList } from '@/lib/utils/return-focus';
import { COMPUTER_COLUMN_CHOICES, fitColumns } from './columns';
import ComputersLoading from './loading';
import { useComputerActions } from './useComputerActions';
import { useComputerColumns } from './useComputerColumns';
import { useComputersSelectionBar } from './useComputersSelectionBar';

const FILTERS = { status: ['enabled', 'disabled'], type: ['dc', 'server', 'workstation'], os: null, ou: null } as const;
const DEFAULT_SORT = { key: 'name', direction: 'asc' } as const;
const STATUS = [
  { value: 'enabled', label: 'Enabled' },
  { value: 'disabled', label: 'Disabled' },
] as const;
const TYPES = [
  { value: 'workstation', label: 'Workstations', noun: 'workstations' },
  { value: 'server', label: 'Servers', noun: 'servers' },
  { value: 'dc', label: 'Domain controllers', noun: 'domain controllers' },
] as const;
/** Part of the name that a computer reports for its operating system. */
const SYSTEMS = ['Windows 11', 'Windows 10', 'Windows Server 2025', 'Windows Server 2022', 'Windows Server 2019', 'Windows Server 2016'].map(
  (name) => ({ value: name, label: name })
);

export default function ComputersPage() {
  return (
    <Suspense fallback={<ComputersLoading />}>
      <Computers />
    </Suspense>
  );
}

function Computers() {
  const rights = useComputerRights();
  const list = useListParams({ filters: FILTERS, defaultSort: DEFAULT_SORT });
  const selection = useSelection(list.key);
  const ous = useOus();

  const { status, type, os, ou } = list.filters;
  const params = useMemo<ComputerListParams>(
    () => ({
      search: list.search,
      ...(status && { enabled: status === 'enabled' }),
      kind: type,
      operatingSystem: os,
      ou,
      sortBy: list.sort.key,
      sortOrder: list.sort.direction,
    }),
    [list.search, status, type, os, ou, list.sort.key, list.sort.direction]
  );
  const computers = useComputerList(params);

  const opened = useOpenRow<ComputerRow>(computers.rows);
  // With a filter the open computer can leave the list, for example after "Disable".
  const openDn = useComputer(opened.openId).data?.dn ?? opened.row?.dn;
  const actions = useComputerActions({
    openDn,
    onDeleted: (computer) => {
      selection.remove([computer.dn]);
      returnFocusToList();
      opened.forget(computer);
    },
    onMoved: (computer) => {
      selection.remove([computer.dn]);
      opened.follow(computer);
    },
  });

  const { visibleKeys, toggleColumn, resetToDefault, filterVisibleColumns } = useColumnVisibility({
    storageKey: 'computers-columns',
    columns: COMPUTER_COLUMN_CHOICES,
  });
  const allColumns = useComputerColumns(rights, actions.run);
  const columns = useMemo(() => fitColumns(filterVisibleColumns(allColumns)), [filterVisibleColumns, allColumns]);

  const typeText = TYPES.find((option) => option.value === type);
  const canExport = rights.can('canExport');
  const fetchPage = useCallback((request: PageRequest) => fetchComputers(params, request), [params]);
  const whole = useWholeList<ComputerRow>({
    list: 'computers',
    what: ['computer', 'computers'],
    selection,
    rows: computers.rows,
    fetchPage,
    columns: computerExportColumns,
    filter: [
      status && `Status: ${status === 'enabled' ? 'Enabled' : 'Disabled'}`,
      typeText && `Type: ${typeText.label}`,
      os && `Operating system: ${os}`,
      ou && `OU: ${containerPath(ou)}`,
      list.search && `Search: ${list.search}`,
    ].filter(Boolean).join(', '),
  });
  const bulk = useComputersSelectionBar({
    selection,
    computers: whole.selected,
    total: computers.totalIsEstimate ? undefined : computers.total,
    onSelectAll: whole.selectAll,
    isSelectingAll: whole.isSelectingAll,
    rights,
    onExport: canExport ? whole.exportSelected : undefined,
    isExporting: whole.isExporting,
    onDeleteOne: (computer) => actions.run('delete', computer),
  });

  const what = [status, typeText?.noun ?? 'computers', os && `with ${os}`].filter(Boolean).join(' ');
  const emptyMessage = `No ${what}${list.search ? ` match “${list.search}”` : ''}${ou ? ` in ${containerPath(ou)}` : ''}`;

  return (
    <>
      <PageHeader title="Computers" count={computers.isUpdating ? 'Updating…' : computers.countLabel} />
      <ListToolbar
        search={<SearchField label="Search computers" placeholder="Name or description" value={list.searchText} onChange={list.setSearchText} />}
        selection={selection.count > 0 && bulk.bar}
        actions={
          <>
            <ColumnVisibilityDropdown columns={COMPUTER_COLUMN_CHOICES} visibleKeys={visibleKeys} onToggleColumn={toggleColumn} onResetToDefault={resetToDefault} />
            {canExport && (
              <Tooltip content={whole.exportLabel}>
                <IconButton variant="ghost" icon={<Download aria-hidden="true" />} aria-label="Export CSV" isLoading={whole.isExporting} onClick={whole.exportAll} />
              </Tooltip>
            )}
          </>
        }
      >
        <FilterButton label="Status" options={STATUS} value={status} onChange={(value) => list.setFilter('status', value)} />
        <FilterButton label="Type" options={TYPES} value={type} onChange={(value) => list.setFilter('type', value)} />
        <FilterButton label="System" options={SYSTEMS} value={os} onChange={(value) => list.setFilter('os', value)} />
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
        label="Computers"
        columns={columns}
        data={computers.rows}
        keyExtractor={(computer) => computer.id}
        rowLabel={(computer) => computer.name}
        openId={opened.row?.id ?? null}
        onRowClick={opened.openRow}
        selection={rights.can('canBulkOperations') ? selection : undefined}
        onSort={list.setSort}
        sortKey={list.sort.key}
        sortDirection={list.sort.direction}
        isLoading={computers.isLoading}
        isUpdating={computers.isUpdating}
        error={computers.failed === 'list' ? errorMessage(computers.error) : null}
        errorTitle="Computers could not be loaded"
        onRetry={computers.retry}
        emptyMessage={emptyMessage}
        emptyAction={list.isFiltered ? { label: 'Clear filters', onClick: list.clear } : undefined}
      />
      <InfiniteListFooter list={computers} what="computers" />

      <ComputerInspector
        id={opened.openId}
        row={opened.row}
        onClose={opened.close}
        onPrevious={opened.onPrevious}
        onNext={opened.onNext}
        rights={rights}
        onAction={actions.run}
        running={actions.running}
        failure={actions.failure}
      />
      {actions.dialogs}
      {bulk.dialogs}
    </>
  );
}
