'use client';

import { Suspense, useCallback, useMemo } from 'react';
import { Download } from 'lucide-react';
import {
  ColumnVisibilityDropdown,
  DataTable,
  EmptyState,
  FilterButton,
  IconButton,
  InfiniteListFooter,
  ListToolbar,
  PageHeader,
  SearchField,
  Tooltip,
} from '@/components/ui';
import UserInspector from '@/components/users/UserInspector';
import { useUserRights } from '@/components/users/useUserRights';
import { useColumnVisibility, useListParams, useSelection } from '@/hooks';
import { useOpenRow } from '@/hooks/useOpenRow';
import { useWholeList } from '@/hooks/useWholeList';
import { errorMessage, fetchExpiringPasswords, useDomainPasswordPolicy, useExpiringPasswords, useUser, type PageRequest } from '@/lib/query';
import type { PasswordListParams, PasswordRow } from '@/lib/types/dto';
import { passwordExportColumns } from '@/lib/utils/export';
import { returnFocusToList } from '@/lib/utils/return-focus';
import { useUserActions } from '../users/useUserActions';
import { useUsersSelectionBar } from '../users/useUsersSelectionBar';
import { PASSWORD_COLUMN_CHOICES } from './columns';
import PasswordsLoading from './loading';
import { URGENCY_LABEL, timeLeft } from './time-left';
import { usePasswordColumns } from './usePasswordColumns';

/** How far to look ahead, in days. Expired passwords are always in the list, and with 0 only they are. */
const WINDOWS = ['0', '7', '14', '30', '90'] as const;
type Window = (typeof WINDOWS)[number];
const DEFAULT_WINDOW = '30';
const WINDOW_OPTIONS = WINDOWS.map((days) => ({ value: days, label: days === '0' ? 'Expired' : `Next ${days} days` }));

const FILTERS = { days: WINDOWS } as const;
const DEFAULT_SORT = { key: 'daysUntilExpiry', direction: 'asc' } as const;
const BY_TIME = ['daysUntilExpiry', 'passwordExpires', 'passwordLastSet'];
const groupLabel = (user: PasswordRow) => {
  const left = timeLeft(user.passwordExpiresAt);
  return left ? URGENCY_LABEL[left.urgency] : 'Not known';
};

export default function PasswordExpiryPage() {
  return (
    <Suspense fallback={<PasswordsLoading />}>
      <Passwords />
    </Suspense>
  );
}

function Passwords() {
  const rights = useUserRights();
  const policy = useDomainPasswordPolicy();
  const maxAge = policy.data?.maxAgeDays;
  const list = useListParams({ filters: FILTERS, defaultSort: DEFAULT_SORT });
  const selection = useSelection(list.key);

  const days: Window = list.filters.days ?? DEFAULT_WINDOW;
  const setDays = (value: Window) => list.setFilter('days', value === DEFAULT_WINDOW ? undefined : value);
  const params = useMemo<PasswordListParams>(
    () => ({ search: list.search, days: Number(days), sortBy: list.sort.key, sortOrder: list.sort.direction }),
    [list.search, days, list.sort.key, list.sort.direction]
  );
  const passwords = useExpiringPasswords(params, { enabled: maxAge !== null });

  const opened = useOpenRow<PasswordRow>(passwords.rows);
  // After a reset the account is no longer in the list, but still open.
  const openDn = useUser(opened.openId).data?.dn ?? opened.row?.dn;
  const actions = useUserActions({
    openDn,
    onDeleted: (user) => {
      selection.remove([user.dn]);
      returnFocusToList();
      opened.forget(user as PasswordRow);
    },
    onMoved: (user) => {
      selection.remove([user.dn]);
      opened.follow(user as PasswordRow);
    },
  });

  const { visibleKeys, toggleColumn, resetToDefault, filterVisibleColumns } = useColumnVisibility({
    storageKey: 'passwords-columns',
    columns: PASSWORD_COLUMN_CHOICES,
  });
  const allColumns = usePasswordColumns(rights, actions.run);
  const columns = useMemo(() => filterVisibleColumns(allColumns), [filterVisibleColumns, allColumns]);

  const when = days === '0' ? 'have expired' : `expire in the next ${days} days`;
  const canExport = rights.can('canExport');
  const fetchPage = useCallback((request: PageRequest) => fetchExpiringPasswords(params, request), [params]);
  const whole = useWholeList<PasswordRow>({
    list: 'passwords',
    what: ['account', 'accounts'],
    selection,
    rows: passwords.rows,
    hasMore: passwords.hasMore,
    fetchPage,
    columns: passwordExportColumns,
    filter: `Passwords that ${when}${list.search ? `, Search: ${list.search}` : ''}`,
  });
  const bulk = useUsersSelectionBar({
    selection,
    users: whole.selected,
    total: passwords.totalIsEstimate ? undefined : passwords.total,
    onSelectAll: whole.selectAll,
    isSelectingAll: whole.isSelectingAll,
    rights,
    onExport: canExport ? whole.exportSelected : undefined,
    isExporting: whole.isExporting,
    onDeleteOne: (user) => actions.run('delete', user),
  });

  if (maxAge === null) {
    return (
      <>
        <PageHeader title="Password expiry" />
        <EmptyState title="Passwords do not expire in this domain" description="The default domain policy sets no maximum password age." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Password expiry"
        count={passwords.isUpdating ? 'Updating…' : passwords.countLabel}
        actions={
          !!maxAge && (
            <p title="Set by the default domain policy. A fine-grained policy can differ and is not considered here." className="text-[var(--color-text-tertiary)] tabular-nums">
              Passwords last {maxAge} days
            </p>
          )
        }
      />
      <ListToolbar
        search={<SearchField label="Search accounts" placeholder="Name, username or email" value={list.searchText} onChange={list.setSearchText} />}
        selection={whole.selected.length > 0 && bulk.bar}
        actions={
          <>
            <ColumnVisibilityDropdown columns={PASSWORD_COLUMN_CHOICES} visibleKeys={visibleKeys} onToggleColumn={toggleColumn} onResetToDefault={resetToDefault} />
            {canExport && (
              <Tooltip content={whole.exportLabel}>
                <IconButton variant="ghost" icon={<Download aria-hidden="true" />} aria-label="Export CSV" isLoading={whole.isExporting} onClick={whole.exportAll} />
              </Tooltip>
            )}
          </>
        }
      >
        <FilterButton label="Passwords" options={WINDOW_OPTIONS} value={list.filters.days} defaultValue={DEFAULT_WINDOW} onChange={(value) => setDays(value ?? DEFAULT_WINDOW)} />
      </ListToolbar>

      <DataTable
        label="Passwords"
        columns={columns}
        data={passwords.rows}
        keyExtractor={(user) => user.id}
        rowLabel={(user) => user.name}
        groupLabel={days !== '0' && BY_TIME.includes(list.sort.key) ? groupLabel : undefined}
        openId={opened.row?.id ?? null}
        onRowClick={opened.openRow}
        selection={rights.can('canBulkOperations') ? selection : undefined}
        onSort={list.setSort}
        sortKey={list.sort.key}
        sortDirection={list.sort.direction}
        isLoading={passwords.isLoading}
        isUpdating={passwords.isUpdating}
        error={passwords.failed === 'list' ? errorMessage(passwords.error) : null}
        errorTitle="Expiring passwords could not be loaded"
        onRetry={passwords.retry}
        emptyMessage={list.search ? `No passwords that ${when} match “${list.search}”` : `No passwords ${when}`}
        emptyAction={
          list.search
            ? { label: 'Clear search', onClick: () => list.setSearchText('') }
            : days === '90'
              ? undefined
              : { label: 'Look 90 days ahead', onClick: () => setDays('90') }
        }
      />
      <InfiniteListFooter list={passwords} what="accounts" />

      <UserInspector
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
