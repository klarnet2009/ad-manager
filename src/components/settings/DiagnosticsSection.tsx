'use client';

import { RefreshCw } from 'lucide-react';
import LoadFailure from '@/components/layout/LoadFailure';
import { Badge, Button, DateTime, Skeleton, Table, type TableColumn } from '@/components/ui';
import { errorMessage, useDiagnostics, type Diagnostics } from '@/lib/query';
import { Fact, FactList } from './FactList';
import { SettingsGroup, SettingsSection } from './SettingsSection';

type Operation = Diagnostics['persisted']['recentSlowOperations'][number];
type Counts = { total: number; timeouts: number; errors: number } | null;

const number = (value: number) => value.toLocaleString('en');

const OPERATIONS: TableColumn<Operation>[] = [
  { key: 'timestamp', header: 'Time', mobile: 'title', numeric: true, render: (time: string) => <DateTime value={time} /> },
  { key: 'idempotent', header: 'Kind', width: '5rem', mobile: 'subtitle', render: (isRead: boolean) => (isRead ? 'Read' : 'Write') },
  { key: 'durationMs', header: 'Duration', width: '7rem', numeric: true, mobile: 'subtitle', render: (ms: number) => `${number(ms)} ms` },
  {
    key: 'outcome',
    header: 'Result',
    width: '6rem',
    mobile: 'trailing',
    render: (outcome: Operation['outcome']) =>
      outcome === 'ok' ? 'Slow' : <Badge variant={outcome === 'timeout' ? 'warning' : 'error'} size="xs">{outcome === 'timeout' ? 'Timeout' : 'Error'}</Badge>,
  },
  { key: 'errorName', header: 'Error', width: '11rem', mobile: 'hidden' },
];

/** How the connection to the directory is doing: for finding out why something is slow. */
export default function DiagnosticsSection() {
  const { data, error, isPending, isFetching, refetch } = useDiagnostics();
  const readAgain = () => void refetch();
  const boot = data?.sinceBoot;
  const pool = data?.pool;
  const history = data?.persisted;
  const slow = boot ? `slower than ${number(boot.slowThresholdMs)} ms` : 'slow';

  return (
    <SettingsSection
      title="Diagnostics"
      description={`Requests to the directory that were ${slow}, timed out or failed.`}
      action={
        <Button variant="outline" leftIcon={<RefreshCw className="size-4" aria-hidden="true" />} onClick={readAgain} isLoading={isFetching}>
          Refresh
        </Button>
      }
    >
      {error ? (
        <LoadFailure text="Diagnostics could not be loaded" detail={errorMessage(error)} onRetry={readAgain} />
      ) : (
        <>
          <FactList>
            <Fact label="Server started" isLoading={isPending}>{boot && <DateTime value={boot.bootedAt} />}</Fact>
            <Fact label="Requests since then" isLoading={isPending}>{boot && <span className="tabular-nums">{number(boot.totalCalls)}</span>}</Fact>
            <Fact label="Connections" isLoading={isPending}>
              {pool && <span className="tabular-nums">{`${pool.size} open, ${pool.healthy} healthy, ${pool.inUse} in use`}</span>}
            </Fact>
          </FactList>

          <SettingsGroup title="Slow and failed requests">
            <table className="w-full border-t border-[var(--color-border-primary)] text-sm tabular-nums">
              <thead>
                <tr className="h-8 border-b border-[var(--color-border-primary)] text-xs text-[var(--color-text-tertiary)]">
                  <th scope="col" className="text-start font-medium">Period</th>
                  {['Slow', 'Timeouts', 'Errors'].map((name) => <th key={name} scope="col" className="w-20 text-end font-medium sm:w-28">{name}</th>)}
                </tr>
              </thead>
              <tbody>
                <Period label="Last hour" counts={history?.counts.last1h} isLoading={isPending} />
                <Period label="Last 24 hours" counts={history?.counts.last24h} isLoading={isPending} />
                <Period label="Last 7 days" counts={history?.counts.last7d} isLoading={isPending} />
                <Period
                  label="Since the start"
                  counts={boot && { total: boot.slowCalls, timeouts: boot.timeoutCalls, errors: boot.errorCalls }}
                  isLoading={isPending}
                />
              </tbody>
            </table>
          </SettingsGroup>

          <SettingsGroup title="Latest requests of this kind">
            {history?.recentSlowOperations.length === 0 ? (
              <p className="border-t border-[var(--color-border-primary)] py-3 text-sm text-[var(--color-text-secondary)]">
                None in the last {history.retentionDays} days.
              </p>
            ) : (
              // The table pads its edges by --page-x and 10px. Here it stands on the edges of the text.
              <div className="border-t border-[var(--color-border-primary)] [--page-x:-0.625rem] [&>*]:mx-0">
                <Table
                  label="Slow and failed requests"
                  columns={OPERATIONS}
                  data={history?.recentSlowOperations ?? []}
                  keyExtractor={(row) => String(row.id)}
                  isLoading={isPending}
                  skeletonRows={4}
                  compact
                />
              </div>
            )}
          </SettingsGroup>
        </>
      )}
    </SettingsSection>
  );
}

function Period({ label, counts, isLoading }: { label: string; counts: Counts | undefined; isLoading: boolean }) {
  const cells = [counts?.total, counts?.timeouts, counts?.errors];
  return (
    <tr className="h-9 border-b border-[var(--color-border-subtle)]">
      <th scope="row" className="text-start font-normal text-[var(--color-text-primary)]">{label}</th>
      {cells.map((value, index) => (
        <td key={index} className={value ? 'text-end text-[var(--color-text-primary)]' : 'text-end text-[var(--color-text-tertiary)]'}>
          {isLoading ? <Skeleton width={20} height={10} className="ms-auto" /> : value === undefined ? '—' : number(value)}
        </td>
      ))}
    </tr>
  );
}
