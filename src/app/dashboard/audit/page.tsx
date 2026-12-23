'use client';

import { useState, useEffect, useDeferredValue, useMemo, useCallback, useRef, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Check, Copy, Download } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Select,
  DataTable,
  EmptyState,
  PageHeader,
  ResponsiveFilterBar,
  FILTER_ITEM,
  ListToolbar,
  SearchField,
  TABLE_SURFACE,
  Modal,
  IconButton,
  type TableColumn,
  useToast,
  ColumnVisibilityDropdown,
} from '@/components/ui';
import { useColumnVisibility, type ColumnDefinition } from '@/hooks';
import type { AuditLogEntry, AuditSeverity } from '@/lib/services/audit.service';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { exportToCSV, auditExportColumns, generateFilename } from '@/lib/utils/export';
import { formatDateTime } from '@/lib/utils/ad-time';
import { actionLabel, describeEvent, UNATTRIBUTED_ACTOR } from './audit-text';

const PAGE_SIZE = 50;
/** The API returns at most this many events of the app's own log. */
const API_ROW_LIMIT = 5000;

const AUDIT_AVAILABLE_COLUMNS: ColumnDefinition[] = [
  { key: 'timestamp', label: 'Time', required: true },
  { key: 'action', label: 'Action', required: true },
  { key: 'objectName', label: 'Target' },
  { key: 'performedBy', label: 'Actor' },
  { key: 'severity', label: 'Severity', defaultVisible: false },
  { key: 'ipAddress', label: 'Source IP' },
];

/** `days` is what the API accepts. The last hour is cut from the last day. */
const RANGES: Record<string, { label: string; days: number }> = {
  '1h': { label: 'Last hour', days: 1 },
  '24h': { label: 'Last 24 hours', days: 1 },
  '7d': { label: 'Last 7 days', days: 7 },
  '30d': { label: 'Last 30 days', days: 30 },
  all: { label: 'Last 12 months', days: 365 },
};

const SEVERITY_RANK: Record<AuditSeverity, number> = { info: 0, warning: 1, error: 2, critical: 3 };

/** What the severity filter offers. "Failed" is an outcome, but people look for both in one place. */
const SEVERITY_FILTERS: Record<string, { label: string; matches: (log: AuditLogEntry) => boolean }> = {
  attention: { label: 'Failed or critical', matches: (log) => !log.success || log.severity === 'critical' },
  critical: { label: 'Critical', matches: (log) => log.severity === 'critical' },
  error: { label: 'Error', matches: (log) => log.severity === 'error' },
  warning: { label: 'Warning', matches: (log) => log.severity === 'warning' },
  info: { label: 'Info', matches: (log) => log.severity === 'info' },
};

/** The log uses fixed words where no person is known. */
const ACTOR_NAMES: Record<string, string> = {
  [UNATTRIBUTED_ACTOR]: 'Not recorded',
  Unknown: 'Unknown',
  SYSTEM: 'AD Manager',
  System: 'AD Manager',
};
const actorName = (actor: string) => ACTOR_NAMES[actor] ?? actor;

function sentence(log: AuditLogEntry): string {
  const { actor, text } = describeEvent({ ...log, failed: !log.success });
  return actor ? `${actor} ${text}` : text;
}

/** Only the exceptions carry a badge. */
function outcomeBadge(log: AuditLogEntry): ReactNode {
  if (log.severity === 'critical') return <Badge variant="error" size="xs">Critical</Badge>;
  // The name of these actions already says that they failed.
  if (log.action === 'login_failed' || log.action === 'session_invalid') return null;
  if (!log.success) return <Badge variant="error" size="xs">Failed</Badge>;
  return null;
}

type AuditRow = AuditLogEntry & { summary: string };

export default function AuditLogPage() {
  const { addToast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedId = searchParams.get('id');

  const [isLoading, setIsLoading] = useState(true);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loadedAt, setLoadedAt] = useState(0);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isForbidden, setIsForbidden] = useState(false);
  const [scanFailed, setScanFailed] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);
  const [filterAction, setFilterAction] = useState<string>('all');
  const [filterSeverity, setFilterSeverity] = useState<string>(() => {
    const severity = searchParams.get('severity') ?? '';
    return Object.hasOwn(SEVERITY_FILTERS, severity) ? severity : 'all';
  });
  const [filterUser, setFilterUser] = useState<string>('all');
  const [dateRange, setDateRange] = useState<string>(() => {
    const range = searchParams.get('range') ?? '';
    return Object.hasOwn(RANGES, range) ? range : '7d';
  });
  const [currentPage, setCurrentPage] = useState(1);

  // The dialog keeps the last entry while it fades out.
  const [openEntry, setOpenEntry] = useState<AuditLogEntry | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<string>('timestamp');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE);

  const {
    visibleKeys,
    toggleColumn,
    resetToDefault,
    filterVisibleColumns,
    columns: columnDefs,
  } = useColumnVisibility({
    // Severity is hidden by default. The key is versioned so that a column choice
    // saved under another key does not override the defaults.
    storageKey: 'audit-table-columns-v2',
    columns: AUDIT_AVAILABLE_COLUMNS,
  });

  // Reset to page 1 when filters change.
  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, filterAction, filterSeverity, filterUser, dateRange]);

  const fetchAuditLogs = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setFetchError(null);
    try {
      const response = await csrfFetch(`/api/audit?days=${RANGES[dateRange].days}`, { signal });
      if (response.status === 403) {
        setIsForbidden(true);
        return;
      }
      if (!response.ok) throw new Error(`The audit log could not be loaded (status ${response.status}).`);
      const data = await response.json();
      setLogs(data);
      setScanFailed(response.headers.get('X-Directory-Scan') === 'failed');
      setLoadedAt(Date.now());
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      console.error('Error fetching audit logs:', error);
      setFetchError(
        error instanceof TypeError
          ? 'The server did not answer. Check your connection and try again.'
          : error?.message || 'The audit log could not be loaded.'
      );
    } finally {
      if (!signal?.aborted) {
        setIsLoading(false);
      }
    }
  }, [dateRange]);

  useEffect(() => {
    const ac = new AbortController();
    fetchAuditLogs(ac.signal);
    return () => ac.abort();
  }, [fetchAuditLogs]);

  const showEntry = useCallback((entry: AuditLogEntry) => {
    setOpenEntry(entry);
    setIsDetailOpen(true);
  }, []);

  // A link from the dashboard names one event.
  const openedId = useRef<string | null>(null);
  useEffect(() => {
    if (!requestedId || loadedAt === 0 || openedId.current === requestedId) return;
    const entry = logs.find((log) => log.id === requestedId);
    if (entry) {
      openedId.current = requestedId;
      showEntry(entry);
    } else addToast('info', 'That event is not in the selected period. Choose a longer date range.');
  }, [requestedId, loadedAt, logs, showEntry, addToast]);

  const closeEntry = () => {
    setIsDetailOpen(false);
    if (requestedId) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('id');
      router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
    }
  };

  // Memoized filter pipeline. Search input is deferred so typing doesn't
  // re-scan every keystroke.
  const filteredLogs = useMemo(() => {
    const searchLower = deferredSearch.trim().toLowerCase();
    const hourCutoff = dateRange === '1h' ? loadedAt - 3600000 : null;
    return logs.filter((log) => {
      if (hourCutoff !== null) {
        const ts = new Date(log.timestamp).getTime();
        if (!Number.isFinite(ts) || ts < hourCutoff) return false;
      }

      const matchesSearch = [log.objectName, log.performedBy, log.details, log.objectDn].some((value) =>
        String(value || '').toLowerCase().includes(searchLower)
      );
      const matchesAction = filterAction === 'all' || log.action === filterAction;
      const matchesSeverity = filterSeverity === 'all' || SEVERITY_FILTERS[filterSeverity].matches(log);
      const matchesUser = filterUser === 'all' || log.performedBy === filterUser;

      return matchesSearch && matchesAction && matchesSeverity && matchesUser;
    });
  }, [loadedAt, logs, deferredSearch, filterAction, filterSeverity, filterUser, dateRange]);

  const handleExport = () => {
    exportToCSV({
      filename: generateFilename('audit_logs_export'),
      columns: auditExportColumns,
      data: filteredLogs,
    });
  };

  const sortedLogs = useMemo(() => {
    const direction = sortDirection === 'asc' ? 1 : -1;
    return [...filteredLogs].sort((a, b) => {
      if (sortKey === 'timestamp') {
        return direction * (new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      }
      if (sortKey === 'severity') {
        return direction * (SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
      }
      const text = (log: AuditLogEntry) =>
        sortKey === 'action' ? actionLabel(log.action) : String(log[sortKey as keyof AuditLogEntry] ?? '');
      return direction * text(a).localeCompare(text(b));
    });
  }, [filteredLogs, sortKey, sortDirection]);

  const paginatedLogs = useMemo<AuditRow[]>(
    () =>
      sortedLogs
        .slice((currentPage - 1) * pageSize, currentPage * pageSize)
        .map((log) => ({ ...log, summary: sentence(log) })),
    [sortedLogs, currentPage, pageSize]
  );

  // The chosen value stays on the list when the new period does not contain it.
  // Without it the select would show "All" while the filter still applies.
  const actorOptions = useMemo(() => {
    const actors = new Set(logs.map((log) => log.performedBy));
    if (filterUser !== 'all') actors.add(filterUser);
    return [...actors].sort((a, b) => a.localeCompare(b));
  }, [logs, filterUser]);

  const actionOptions = useMemo(() => {
    const actions = new Set<string>(logs.map((log) => log.action));
    if (filterAction !== 'all') actions.add(filterAction);
    return [...actions]
      .map((value) => ({ value, label: actionLabel(value) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [logs, filterAction]);

  const activeFilterCount = [filterAction, filterSeverity, filterUser].filter((value) => value !== 'all').length;
  const hasActiveFilters = searchTerm !== '' || activeFilterCount > 0;

  const clearAllFilters = () => {
    setSearchTerm('');
    setFilterAction('all');
    setFilterSeverity('all');
    setFilterUser('all');
  };

  const copyToClipboard = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      addToast('error', 'Could not copy to clipboard');
    }
  };

  const columns = useMemo<TableColumn<AuditRow>[]>(() => {
    // One button per row. Its hit area covers the row, so the mouse, the
    // keyboard and a screen reader all use the same control.
    const openButton = (row: AuditRow, label: ReactNode) => (
      <button
        type="button"
        onClick={() => showEntry(row)}
        aria-label={`Open details: ${row.summary}, ${formatDateTime(row.timestamp)}`}
        // It covers the cells, so a title of their own would never show.
        title={[formatDateTime(row.timestamp, '', true), row.objectDn || row.objectName].filter(Boolean).join('\n')}
        className="inline-link text-left font-medium text-[var(--color-text-primary)] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[var(--color-border-focus)]"
      >
        {label}
      </button>
    );
    const muted = 'text-[var(--color-text-secondary)]';

    return [
      {
        key: 'timestamp',
        header: 'Time',
        numeric: true,
        sortable: true,
        mobilePriority: 'hidden',
        render: (_v, row) => (
          <time dateTime={row.timestamp} className={`whitespace-nowrap ${muted}`}>
            {formatDateTime(row.timestamp)}
          </time>
        ),
        width: '150px',
      },
      {
        key: 'action',
        header: 'Action',
        sortable: true,
        className: 'whitespace-nowrap',
        mobilePriority: 'hidden',
        render: (_v, row) => (
          <span className="flex items-center gap-2">
            {openButton(row, actionLabel(row.action))}
            {outcomeBadge(row)}
          </span>
        ),
      },
      {
        key: 'objectName',
        header: 'Target',
        sortable: true,
        mobilePriority: 'hidden',
        render: (_v, row) => {
          // A sign-in has no target other than the person.
          const isSelf = row.objectType === 'system' && row.objectName === row.performedBy;
          return (
            <span className="block max-w-[22rem] truncate md:max-xl:max-w-36">
              {isSelf ? '—' : row.objectName || '—'}
            </span>
          );
        },
      },
      {
        key: 'performedBy',
        header: 'Actor',
        sortable: true,
        className: 'whitespace-nowrap',
        mobilePriority: 'hidden',
        render: (_v, row) =>
          row.performedBy in ACTOR_NAMES ? (
            <span className="text-[var(--color-text-tertiary)]">{actorName(row.performedBy)}</span>
          ) : (
            row.performedBy
          ),
      },
      {
        key: 'severity',
        header: 'Severity',
        sortable: true,
        mobilePriority: 'hidden',
        render: (_v, row) => <span className={muted}>{severityLabel(row.severity)}</span>,
      },
      {
        key: 'ipAddress',
        header: 'Source IP',
        numeric: true,
        sortable: true,
        mobilePriority: 'hidden',
        render: (_v, row) =>
          row.ipAddress ? <span className={`font-mono text-xs ${muted}`}>{row.ipAddress}</span> : '—',
        width: '110px',
      },
      {
        key: 'summary',
        header: 'Event',
        // Phones only: the whole event is one sentence instead of a grid of fields.
        className: 'md:hidden',
        mobilePriority: 'primary',
        render: (_v, row) => (
          <span className="block font-normal">
            {openButton(row, row.summary)}
            <span className="mt-0.5 flex items-center gap-2 text-[var(--color-text-secondary)]">
              <time dateTime={row.timestamp} className="tabular-nums">{formatDateTime(row.timestamp)}</time>
              {outcomeBadge(row)}
            </span>
          </span>
        ),
      },
    ];
  }, [showEntry]);

  const visibleColumns = useMemo(
    () => [...filterVisibleColumns(columns), columns[columns.length - 1]],
    [filterVisibleColumns, columns]
  );

  const header = (
    <PageHeader
      title="Audit log"
      subtitle="Sign-ins and changes made in AD Manager, and changes seen in the directory"
      actions={
        !isForbidden && (
          <>
            <ColumnVisibilityDropdown
              columns={columnDefs}
              visibleKeys={visibleKeys}
              onToggleColumn={toggleColumn}
              onResetToDefault={resetToDefault}
              className="max-md:hidden"
            />
            <Button
              variant="outline"
              leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
              onClick={handleExport}
              disabled={filteredLogs.length === 0}
            >
              Export CSV
            </Button>
          </>
        )
      }
    />
  );

  if (isForbidden) {
    return (
      <div className="space-y-6">
        {header}
        <Card padding="none">
          <EmptyState
            title="You do not have permission to read the audit log"
            description="Administrators and operators can read it. Ask an administrator if you need access."
          />
        </Card>
      </div>
    );
  }

  // Rows read from the directory have other ids and do not count towards the limit.
  const isTruncated = !isLoading && !fetchError && logs.filter((log) => /^\d+$/.test(log.id)).length >= API_ROW_LIMIT;
  const isEmpty = !isLoading && !fetchError && filteredLogs.length === 0;

  return (
    <div>
      {header}

      <form
        role="search"
        aria-label="Audit log"
        onSubmit={(e) => e.preventDefault()}
      >
        <ListToolbar
          search={
            <SearchField
              id="audit-search"
              label="Search audit log"
              placeholder="Search target, actor, DN or details"
              value={searchTerm}
              onChange={setSearchTerm}
            />
          }
        >
          <ResponsiveFilterBar activeCount={activeFilterCount}>
            <FilterSelect id="audit-range" label="Date range" value={dateRange} onChange={setDateRange}>
              {Object.entries(RANGES).map(([value, { label }]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </FilterSelect>
            <FilterSelect id="audit-action" label="Action" value={filterAction} onChange={setFilterAction}>
              <option value="all">All actions</option>
              {actionOptions.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </FilterSelect>
            <FilterSelect id="audit-actor" label="Actor" value={filterUser} onChange={setFilterUser}>
              <option value="all">All actors</option>
              {actorOptions.map((actor) => (
                <option key={actor} value={actor}>
                  {actorName(actor)}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect id="audit-severity" label="Severity" value={filterSeverity} onChange={setFilterSeverity}>
              <option value="all">All severities</option>
              {Object.entries(SEVERITY_FILTERS).map(([value, { label }]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </FilterSelect>
            {hasActiveFilters && !isEmpty && (
              <Button variant="ghost" onClick={clearAllFilters}>
                Clear filters
              </Button>
            )}
          </ResponsiveFilterBar>
        </ListToolbar>
      </form>

      <div className="space-y-3">
        {isTruncated && (
          <p className="text-sm text-[var(--color-text-secondary)]">
            This period holds more events than can be loaded. Only the newest are shown and exported: choose a
            shorter date range to see the rest.
          </p>
        )}
        {scanFailed && !isLoading && !fetchError && (
          <p className="text-sm text-[var(--color-text-secondary)]">
            Some changes made outside AD Manager could not be read, so this list may be incomplete.
          </p>
        )}

        {isEmpty ? (
          <div className={TABLE_SURFACE}>
            <EmptyState
              title={hasActiveFilters ? 'No events match these filters' : 'No events in this period'}
              description={
                hasActiveFilters
                  ? 'Clear the filters or choose a longer date range.'
                  : 'Sign-ins and changes appear here as they happen. Choose a longer date range to look further back.'
              }
              secondaryAction={hasActiveFilters ? { label: 'Clear filters', onClick: clearAllFilters } : undefined}
            />
          </div>
        ) : (
          <DataTable<AuditRow>
            columns={visibleColumns}
            data={paginatedLogs}
            keyExtractor={(row) => row.id}
            rowClassName={() => 'relative cursor-pointer max-md:py-3'}
            isLoading={isLoading}
            skeletonRows={12}
            error={fetchError}
            onRetry={() => fetchAuditLogs()}
            onSort={(key, dir) => {
              setSortKey(key);
              setSortDirection(dir);
            }}
            sortKey={sortKey}
            sortDirection={sortDirection}
            scrollLabel="Audit log. Scroll horizontally to view all columns."
            mobileLabel="Audit events"
            compact
            pagination={
              isLoading || fetchError
                ? undefined
                : {
                    page: currentPage,
                    pageSize,
                    total: filteredLogs.length,
                    onPageChange: setCurrentPage,
                    onPageSizeChange: (newSize) => {
                      setPageSize(newSize);
                      setCurrentPage(1);
                    },
                    pageSizeOptions: [25, 50, 100],
                  }
            }
          />
        )}
      </div>

      <Modal
        isOpen={isDetailOpen}
        onClose={closeEntry}
        title={openEntry ? sentence(openEntry) : 'Audit event'}
        description={openEntry ? formatDateTime(openEntry.timestamp, '', true) : undefined}
        size="lg"
        footer={
          <Button variant="outline" onClick={closeEntry}>
            Close
          </Button>
        }
      >
        {openEntry && <EntryDetail entry={openEntry} copiedKey={copiedKey} onCopy={copyToClipboard} />}
      </Modal>
    </div>
  );
}

function severityLabel(severity: string): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className={FILTER_ITEM}>
      <label htmlFor={id} className="mb-1 block text-sm text-[var(--color-text-secondary)] md:sr-only">
        {label}
      </label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </Select>
    </div>
  );
}

/** Attribute values can be lists or objects. */
function changeValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.map(String).join('; ') : '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function EntryDetail({
  entry,
  copiedKey,
  onCopy,
}: {
  entry: AuditLogEntry;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  // Values that the event does not carry are left out.
  const rows: { key: string; label: string; value?: ReactNode; copyValue?: string; mono?: boolean }[] = [
    { key: 'action', label: 'Action', value: actionLabel(entry.action) },
    {
      key: 'actor',
      label: 'Actor',
      value:
        entry.performedBy === UNATTRIBUTED_ACTOR
          ? 'Not recorded. AD Manager saw this change in the directory, and AD does not store who made it.'
          : actorName(entry.performedBy),
    },
    { key: 'actorDn', label: 'Actor DN', copyValue: entry.performedByDn, mono: true },
    { key: 'objectName', label: 'Target', value: entry.objectName, copyValue: entry.objectName },
    { key: 'objectDn', label: 'Target DN', copyValue: entry.objectDn, mono: true },
    { key: 'details', label: 'Details', value: entry.details, copyValue: entry.details },
    { key: 'ipAddress', label: 'Source IP', copyValue: entry.ipAddress, mono: true },
    { key: 'severity', label: 'Severity', value: severityLabel(entry.severity) },
    { key: 'id', label: 'Event ID', copyValue: entry.id, mono: true },
  ];

  return (
    <div className="space-y-5">
      {/* The title already says that it failed. */}
      {!entry.success && entry.errorMessage && (
        <Alert variant="error" title="Reason for the failure" description={entry.errorMessage} />
      )}

      <dl className="text-sm">
        {rows
          .filter((row) => row.value || row.copyValue)
          .map((row) => (
            <div key={row.key} className="grid gap-x-6 py-1 sm:grid-cols-[7rem_1fr]">
              <dt className="text-[var(--color-text-secondary)] sm:py-1">{row.label}</dt>
              <dd className="flex min-w-0 items-center gap-2 sm:items-start text-[var(--color-text-primary)]">
                <span className={`min-w-0 flex-1 break-words sm:py-1 ${row.mono ? 'font-mono text-xs leading-5' : ''}`}>
                  {row.value ?? row.copyValue}
                </span>
                {row.copyValue && (
                  <IconButton
                    variant="ghost"
                    size="sm"
                    onClick={() => onCopy(row.copyValue!, row.key)}
                    icon={
                      copiedKey === row.key ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )
                    }
                    className="max-sm:-my-2"
                    title={copiedKey === row.key ? 'Copied' : 'Copy'}
                    aria-label={copiedKey === row.key ? 'Copied' : `Copy ${row.label.toLowerCase()}`}
                  />
                )}
              </dd>
            </div>
          ))}
      </dl>

      {entry.changes && Object.keys(entry.changes).length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">Changed attributes</h3>
          <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border-primary)]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--color-bg-secondary)] text-[var(--color-text-tertiary)]">
                <tr className="border-b border-[var(--color-border-primary)]">
                  {['Attribute', 'Before', 'After'].map((heading) => (
                    <th key={heading} scope="col" className="px-3 py-2 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border-primary)] font-mono">
                {Object.entries(entry.changes).map(([attribute, change]) => (
                  <tr key={attribute} className="align-top">
                    <td className="px-3 py-2">{attribute}</td>
                    <td className="break-all px-3 py-2 text-[var(--color-text-secondary)]">{changeValue(change.old)}</td>
                    <td className="break-all px-3 py-2">{changeValue(change.new)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
