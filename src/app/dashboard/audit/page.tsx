'use client';

import { Suspense, useMemo } from 'react';
import { Download } from 'lucide-react';
import {
  Alert,
  Button,
  ColumnVisibilityDropdown,
  DataTable,
  EmptyState,
  ErrorState,
  IconButton,
  InfiniteListFooter,
  ListToolbar,
  PageHeader,
  SearchField,
  SegmentedControl,
  Tooltip,
  useToast,
} from '@/components/ui';
import { useColumnVisibility, useListParams, useOpenObject } from '@/hooks';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { useSession } from '@/lib/hooks/use-session';
import { errorMessage, fetchAuditEvents, useAuditList, useExport, type AuditPage } from '@/lib/query';
import type { AuditEvent } from '@/lib/types/dto';
import AuditFilters from './AuditFilters';
import AuditInspector from './AuditInspector';
import { AUDIT_COLUMN_CHOICES } from './columns';
import { EXPORT_COLUMNS } from './event';
import { auditParams, filterText, FILTERS, isDefaultPeriod, periodLabel } from './filters';
import AuditLoading from './loading';
import { dayLabel, useAuditColumns } from './useAuditColumns';

const NEWEST_FIRST = { key: 'timestamp', direction: 'desc' } as const;
const VIEWS = [
  { value: 'all', label: 'All events' },
  { value: 'sign-ins', label: 'Sign-ins' },
] as const;

/** On a phone the sentence takes two lines, and starts under the heading of its day. */
const PHONE_ROW = 'max-md:py-2 max-md:ps-[calc(var(--edge-pad)-0.75rem)]';

export default function AuditLogPage() {
  const { can } = usePermissions();
  const { user, loading, refetch } = useSession();
  if (loading) return <AuditLoading />;
  // Without an answer about the person, nothing is known about the permission.
  if (!user) {
    return (
      <>
        <PageHeader title="Audit log" />
        <ErrorState title="The audit log could not be loaded" message="Your session could not be read." onRetry={() => void refetch()} />
      </>
    );
  }
  if (!can('canViewAuditLogs')) {
    return (
      <>
        <PageHeader title="Audit log" />
        <EmptyState
          title="You do not have permission to read the audit log"
          description="Administrators and operators can read it. Ask an administrator if you need access."
        />
      </>
    );
  }
  return (
    <Suspense fallback={<AuditLoading />}>
      <AuditLog canExport={can('canExport')} />
    </Suspense>
  );
}

function AuditLog({ canExport }: { canExport: boolean }) {
  const { addToast } = useToast();
  const list = useListParams({ filters: FILTERS, defaultSort: NEWEST_FIRST });
  const { filters, search } = list;
  const { id, open, close } = useOpenObject();

  // `list.key` stands for the search and all filters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const params = useMemo(() => auditParams(filters, search), [list.key]);
  const events = useAuditList(params);
  const retentionDays = events.lastPage?.retentionDays;
  const scan = events.isUpdating ? undefined : events.lastPage?.directoryScan;

  const index = events.rows.findIndex((row) => row.id === id);
  const openRow = events.rows[index] as AuditEvent | undefined;
  const step = (to: number) => (index >= 0 && events.rows[to] ? () => open(events.rows[to].id) : undefined);

  const { visibleKeys, toggleColumn, resetToDefault, filterVisibleColumns } = useColumnVisibility({
    storageKey: 'audit-columns',
    columns: AUDIT_COLUMN_CHOICES,
  });
  const columns = useAuditColumns(filterVisibleColumns);

  const period = periodLabel(filters, retentionDays);
  const narrowedBy = filterText(filters, search);
  /** The period and the view stay: they say where to look, not what for. */
  const clearFilters = () => {
    const { view, range, from, to } = filters;
    list.clear();
    for (const [key, value] of Object.entries({ view, range, from, to })) list.setFilter(key as 'range', value);
  };
  const isNarrowed = !!search || Object.keys(filters).some((key) => !['view', 'range', 'from', 'to'].includes(key));
  const showWholeLog = () => {
    for (const key of ['from', 'to'] as const) list.setFilter(key, undefined);
    list.setFilter('range', 'all');
  };

  // With filters set, the button that names the usual period can be out of sight in a narrow toolbar.
  const count =
    events.countLabel && isNarrowed && isDefaultPeriod(filters) ? `${events.countLabel}, ${period.toLowerCase()}` : events.countLabel;

  const { exportCsv, isExporting, progress } = useExport('audit');
  const exportEvents = async () => {
    const scans = new Set<AuditPage['directoryScan']>();
    try {
      const { count } = await exportCsv({
        columns: EXPORT_COLUMNS,
        filter: [period, narrowedBy].filter(Boolean).join(', '),
        fetchPage: async (request) => {
          const page = await fetchAuditEvents(params, request);
          scans.add(page.directoryScan);
          return page;
        },
      });
      const isPartial = scans.has('failed') || scans.has('limited');
      addToast(
        isPartial ? 'warning' : 'success',
        `${count.toLocaleString('en')} ${count === 1 ? 'event' : 'events'} exported${isPartial ? '. Some changes made outside AD Manager are missing from the file.' : ''}`
      );
    } catch (error) {
      addToast('error', errorMessage(error), { title: 'No file was written' });
    }
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        count={events.isUpdating ? 'Updating…' : count}
        actions={
          <>
            {retentionDays && (
              <span className="me-2 text-sm text-[var(--color-text-tertiary)] max-md:hidden">The log keeps {retentionDays} days</span>
            )}
            <SegmentedControl
              aria-label="View"
              options={[...VIEWS]}
              value={filters.view ?? 'all'}
              onValueChange={(view) => {
                list.setFilter('view', view === 'sign-ins' ? view : undefined);
                // The two views have different actions, and sign-ins have no type.
                list.setFilter('action', undefined);
                list.setFilter('object', undefined);
              }}
            />
          </>
        }
      />
      <ListToolbar
        search={<SearchField label="Search the audit log" placeholder="Object, actor or detail" value={list.searchText} onChange={list.setSearchText} />}
        actions={
          <>
            <ColumnVisibilityDropdown columns={AUDIT_COLUMN_CHOICES} visibleKeys={visibleKeys} onToggleColumn={toggleColumn} onResetToDefault={resetToDefault} />
            {canExport && (
              <Tooltip content={progress ? `${progress.loaded.toLocaleString('en')} of ${progress.total.toLocaleString('en')}` : 'Export CSV'}>
                <IconButton variant="ghost" icon={<Download aria-hidden="true" />} aria-label="Export CSV" isLoading={isExporting} onClick={() => void exportEvents()} />
              </Tooltip>
            )}
          </>
        }
      >
        <AuditFilters list={list} events={events.rows} retentionDays={retentionDays} />
      </ListToolbar>

      {(scan === 'failed' || scan === 'limited') && (
        <Alert variant="warning" className="mb-2">
          {scan === 'failed' ? (
            <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              Changes made outside AD Manager could not be read, so some may be missing here.
              <Button variant="outline" size="xs" onClick={events.retry}>
                Try again
              </Button>
            </span>
          ) : (
            'The directory holds more changes made outside AD Manager than can be read at once, so some are missing here. Choose a shorter period.'
          )}
        </Alert>
      )}

      <DataTable
        label="Audit events"
        compact
        columns={columns}
        data={events.rows}
        keyExtractor={(event) => event.id}
        groupLabel={dayLabel}
        rowClassName={() => PHONE_ROW}
        openId={openRow?.id ?? null}
        onRowClick={(event) => open(event.id)}
        isLoading={events.isLoading}
        isUpdating={events.isUpdating}
        skeletonRows={16}
        error={events.failed === 'list' ? errorMessage(events.error) : null}
        errorTitle="The audit log could not be loaded"
        onRetry={events.retry}
        emptyMessage={narrowedBy ? 'No events match these filters' : 'No events in this period'}
        emptyDescription={[period, narrowedBy].filter(Boolean).join(', ')}
        emptyAction={
          isNarrowed
            ? { label: 'Clear filters', onClick: clearFilters }
            : filters.range === 'all'
              ? undefined
              : { label: 'Show the whole log', onClick: showWholeLog }
        }
      />
      <InfiniteListFooter list={events} what="events" />

      <AuditInspector
        id={id}
        row={openRow}
        isListLoading={events.isLoading || events.isUpdating}
        onClose={close}
        onPrevious={step(index - 1)}
        onNext={step(index + 1)}
        onHistory={(filter) => {
          list.clear();
          for (const [key, value] of Object.entries(filter)) list.setFilter(key as 'dn' | 'actor', value);
          list.setFilter('range', 'all');
        }}
      />
    </>
  );
}
