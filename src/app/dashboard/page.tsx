'use client';

/**
 * Dashboard: is the directory answering, what needs attention, what happened last.
 *
 * Every figure comes from the API. A check that failed is shown as failed: it
 * never counts as "nothing needs attention".
 */

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ChevronRight, HelpCircle, RefreshCw } from 'lucide-react';
import { Alert, Button, Card, DateTime, PageHeader, Skeleton } from '@/components/ui';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { describeEvent } from './audit/audit-text';

interface ActivityEntry {
  id: string;
  timestamp: string;
  user: string;
  /** The audit action with spaces: "user created". */
  action: string;
  /** Object type and name: "user jsmith". */
  resource: string;
  severity?: string;
  success?: boolean;
}

interface DashboardStats {
  enabledUsers: number | null;
  disabledUsers: number | null;
  totalGroups: number | null;
  organizationalUnits: number | null;
  recentActivity: ActivityEntry[];
  /** All critical events that the log still holds. Null without the permission to read it. */
  criticalTotal: number | null;
  /** Times of the newest critical events. */
  criticalTimes: string[];
}

interface PasswordCheck {
  total: number;
  isLowerBound: boolean;
}

const WEEK_MS = 7 * 86_400_000;
const EXPIRY_DAYS = 7;

// The focus outline goes inside, because the card cuts off what is outside its rows.
const rowLink =
  'flex min-h-11 items-center gap-3 px-4 py-2.5 text-sm transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-bg-hover)] active:bg-[var(--color-bg-tertiary)] focus-visible:-outline-offset-2';

export default function DashboardPage() {
  const { can } = usePermissions();
  const canAudit = can('canViewAuditLogs');

  const [isLoading, setIsLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [failure, setFailure] = useState<{ unreachable: boolean; message: string } | null>(null);
  const [domain, setDomain] = useState<string | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  // Undefined while the check runs, null when it failed.
  const [passwords, setPasswords] = useState<PasswordCheck | null | undefined>(undefined);

  const load = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    // Each part appears as soon as it is ready: the password search can be slow.
    await Promise.all([
      fetchStats(signal).then((result) => {
        if (signal?.aborted) return;
        if (result.domain) setDomain(result.domain);
        setStats(result.stats);
        setFailure(result.failure);
        setCheckedAt(new Date());
      }),
      fetchPasswordCheck(signal).then((result) => {
        if (!signal?.aborted) setPasswords(result);
      }),
    ]);
    if (!signal?.aborted) setIsLoading(false);
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    load(ac.signal);
    return () => ac.abort();
  }, [load]);

  const firstLoad = !checkedAt;
  const status = firstLoad
    ? 'Checking directory…'
    : failure
      ? failure.unreachable
        ? 'Directory unreachable'
        : 'Directory state unknown'
      : 'Directory reachable';

  return (
    <div className="space-y-6">
      <PageHeader
        title={domain ?? 'Dashboard'}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-x-2">
            {!firstLoad && (
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${failure ? 'bg-[var(--color-badge-error-dot)]' : 'bg-[var(--color-badge-success-dot)]'}`}
              />
            )}
            <span>{status}</span>
            {checkedAt && (
              <span className="text-[var(--color-text-tertiary)]">
                Checked at{' '}
                <time dateTime={checkedAt.toISOString()} className="tabular-nums">
                  {checkedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                </time>
              </span>
            )}
          </span>
        }
        actions={
          !failure && (
            <Button
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={() => load()}
              isLoading={isLoading}
            >
              Refresh
            </Button>
          )
        }
      />

      <div role="status" aria-live="polite" aria-busy={isLoading || undefined} className="sr-only">
        {status}
      </div>

      {failure && (
        <Alert
          variant="error"
          title={failure.unreachable ? 'Directory is not answering' : 'The dashboard could not be loaded'}
          description={failure.message}
          action={
            <Button size="sm" variant="outline" onClick={() => load()} isLoading={isLoading}>
              Try again
            </Button>
          }
        />
      )}

      <div className="grid grid-cols-1 gap-6 @4xl/workspace:grid-cols-[minmax(0,1fr)_20rem] @4xl/workspace:grid-rows-[auto_1fr]">
        {!failure && (
          <Section id="attention" title="Needs attention">
            {firstLoad || passwords === undefined ? (
              <SkeletonRows count={1} />
            ) : (
              <Attention stats={stats} passwords={passwords} checkedAt={checkedAt} />
            )}
          </Section>
        )}

        <Section
          id="directory"
          title="In this directory"
          className="@4xl/workspace:col-start-2 @4xl/workspace:row-span-2 @4xl/workspace:row-start-1"
        >
          <ul className="divide-y divide-[var(--color-border-primary)]">
            <Count label="Enabled users" value={stats?.enabledUsers} href="/dashboard/users?status=enabled" loading={firstLoad} />
            <Count label="Disabled users" value={stats?.disabledUsers} href="/dashboard/users?status=disabled" loading={firstLoad} />
            <Count label="Groups" value={stats?.totalGroups} href="/dashboard/groups" loading={firstLoad} />
            <Count
              label="Organizational units"
              value={stats?.organizationalUnits}
              href="/dashboard/structure"
              loading={firstLoad}
            />
          </ul>
        </Section>

        {canAudit && (
          <Section
            id="activity"
            title="Recent activity"
            action={
              <Link
                href="/dashboard/audit"
                className="inline-flex items-center rounded-[var(--radius-sm)] text-sm font-medium text-[var(--color-text-link)] hover:text-[var(--color-text-link-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
              >
                Open audit log
              </Link>
            }
          >
            {firstLoad ? (
              <SkeletonRows count={6} />
            ) : failure ? (
              <p className="px-4 py-3 text-sm text-[var(--color-text-secondary)]">
                {failure.unreachable
                  ? 'Activity is unavailable while the directory is unreachable.'
                  : 'Activity could not be loaded.'}
              </p>
            ) : (
              <Activity entries={stats?.recentActivity ?? []} />
            )}
          </Section>
        )}
      </div>
    </div>
  );
}

async function fetchStats(signal?: AbortSignal): Promise<{
  domain: string | null;
  stats: DashboardStats | null;
  failure: { unreachable: boolean; message: string } | null;
}> {
  try {
    const res = await csrfFetch('/api/dashboard/stats', { signal });
    const data = await res.json().catch(() => ({}));
    const domain = typeof data.domain === 'string' && data.domain ? data.domain : null;
    if (!res.ok) {
      return {
        domain,
        stats: null,
        failure: {
          unreachable: data.directoryReachable === false,
          message: typeof data.error === 'string' ? data.error : `The server answered with status ${res.status}.`,
        },
      };
    }
    return {
      domain,
      stats: {
        enabledUsers: numberOrNull(data.enabledUsers),
        disabledUsers: numberOrNull(data.disabledUsers),
        totalGroups: numberOrNull(data.totalGroups),
        organizationalUnits: numberOrNull(data.organizationalUnits),
        recentActivity: Array.isArray(data.recentActivity) ? data.recentActivity : [],
        criticalTotal: numberOrNull(data.securityAlertCount),
        criticalTimes: Array.isArray(data.securityAlerts)
          ? data.securityAlerts.map((alert: { timestamp: string }) => alert.timestamp)
          : [],
      },
      failure: null,
    };
  } catch {
    return {
      domain: null,
      stats: null,
      failure: { unreachable: false, message: 'The server did not answer. Check your connection and try again.' },
    };
  }
}

async function fetchPasswordCheck(signal?: AbortSignal): Promise<PasswordCheck | null> {
  try {
    const res = await csrfFetch(`/api/users/expiring?days=${EXPIRY_DAYS}&pageSize=100`, { signal });
    if (!res.ok) return null;
    const data = await res.json();
    const total = numberOrNull(data.total);
    return total === null ? null : { total, isLowerBound: data.totalIsEstimate === true };
  } catch {
    return null;
  }
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function Section({
  id,
  title,
  action,
  className = '',
  children,
}: {
  id: string;
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className={`min-w-0 ${className}`}>
      <div className="mb-2 flex min-h-6 items-center justify-between gap-3">
        <h2 id={`${id}-heading`} className="text-base font-semibold text-[var(--color-text-primary)]">
          {title}
        </h2>
        {action}
      </div>
      <Card padding="none" className="overflow-hidden">
        {children}
      </Card>
    </section>
  );
}

function Attention({
  stats,
  passwords,
  checkedAt,
}: {
  stats: DashboardStats | null;
  passwords: PasswordCheck | null;
  checkedAt: Date;
}) {
  const items: ReactNode[] = [];
  const clear: string[] = [];
  const mayReadAudit = stats !== null && stats.criticalTotal !== null;

  if (mayReadAudit) {
    const recent = stats.criticalTimes.filter((time) => checkedAt.getTime() - new Date(time).getTime() < WEEK_MS);
    // The API returns only the newest few, so a full set of recent ones is a lower bound.
    const more = recent.length === stats.criticalTimes.length && stats.criticalTotal! > recent.length;
    if (recent.length > 0) {
      items.push(
        <AttentionRow
          key="critical"
          href="/dashboard/audit?severity=critical"
          title={`${more ? 'At least ' : ''}${plural(recent.length, 'critical event')} in the last 7 days`}
          detail={<>Latest: <DateTime value={recent[0]} /></>}
        />
      );
    } else {
      clear.push('no critical events in the last 7 days');
    }
  }

  if (passwords === null) {
    items.push(
      <li key="passwords" className="flex items-start gap-3 px-4 py-3 text-sm">
        <HelpCircle className="mt-0.5 h-4 w-4 flex-none text-[var(--color-text-tertiary)]" aria-hidden="true" />
        <div>
          <p className="font-medium text-[var(--color-text-primary)]">Password expiry could not be checked</p>
          <p className="text-[var(--color-text-secondary)]">Refresh the page to check it again.</p>
        </div>
      </li>
    );
  } else if (passwords.total > 0) {
    items.push(
      <AttentionRow
        key="passwords"
        href={`/dashboard/passwords?days=${EXPIRY_DAYS}`}
        title={`${passwords.isLowerBound ? 'At least ' : ''}${plural(passwords.total, 'password')} expired or expiring within ${EXPIRY_DAYS} days`}
      />
    );
  } else {
    clear.push(`no passwords expired or expiring within ${EXPIRY_DAYS} days`);
  }

  if (items.length > 0) {
    return <ul className="divide-y divide-[var(--color-border-primary)]">{items}</ul>;
  }
  const checks = clear.join(', ');
  return (
    <div className="flex items-start gap-3 px-4 py-3 text-sm">
      <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-[var(--color-tint-success-text)]" aria-hidden="true" />
      <div>
        <p className="font-medium text-[var(--color-text-primary)]">Nothing needs attention</p>
        <p className="text-[var(--color-text-secondary)]">{checks.charAt(0).toUpperCase() + checks.slice(1)}.</p>
      </div>
    </div>
  );
}

function AttentionRow({ href, title, detail }: { href: string; title: string; detail?: ReactNode }) {
  return (
    <li>
      <Link href={href} className={rowLink}>
        <AlertTriangle className="h-4 w-4 flex-none text-[var(--color-tint-warning-text)]" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-[var(--color-text-primary)]">{title}</span>
          {detail && <span className="block text-[var(--color-text-secondary)]">{detail}</span>}
        </span>
        <Chevron />
      </Link>
    </li>
  );
}

function Count({ label, value, href, loading }: { label: string; value: number | null | undefined; href: string; loading: boolean }) {
  return (
    <li>
      <Link href={href} className={rowLink}>
        <span className="min-w-0 flex-1 text-[var(--color-text-secondary)]">{label}</span>
        {loading ? (
          <Skeleton width={32} height={18} rounded="sm" />
        ) : (
          <span className="text-base font-semibold tabular-nums text-[var(--color-text-primary)]">
            {value?.toLocaleString('en-US') ?? '—'}
          </span>
        )}
        <Chevron />
      </Link>
    </li>
  );
}

function Activity({ entries }: { entries: ActivityEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className="px-4 py-3 text-sm text-[var(--color-text-secondary)]">
        No recent changes. Changes made in AD Manager and failed sign-ins appear here.
      </p>
    );
  }

  // Repeats in a row, such as ten sign-ins of one person, take one line.
  const groups: { entry: ActivityEntry; actor: string | null; text: string; times: number }[] = [];
  for (const entry of entries) {
    const space = entry.resource.indexOf(' ');
    const { actor, text } = describeEvent({
      action: entry.action.replace(/ /g, '_'),
      objectType: entry.resource.slice(0, space),
      objectName: entry.resource.slice(space + 1),
      performedBy: entry.user,
      failed: entry.success === false,
    });
    const last = groups.at(-1);
    if (last && last.actor === actor && last.text === text) last.times += 1;
    else groups.push({ entry, actor, text, times: 1 });
  }

  return (
    <ul className="divide-y divide-[var(--color-border-primary)]">
      {groups.map(({ entry, actor, text, times }) => (
        <li key={entry.id}>
          <Link href={auditEntryHref(entry)} className={`${rowLink} flex-wrap justify-between gap-x-4 gap-y-0`}>
            <span className="min-w-0 break-words text-[var(--color-text-secondary)]">
              {actor && <span className="font-medium text-[var(--color-text-primary)]">{actor}</span>}
              {actor && ' '}
              <span className={actor ? undefined : 'text-[var(--color-text-primary)]'}>{text}</span>
              {times > 1 && ` ${times} times`}
            </span>
            <span className="flex-none text-[var(--color-text-tertiary)]">
              <DateTime value={entry.timestamp} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The audit log opens on the last 7 days, so an older entry has to ask for a wider range. */
function auditEntryHref({ id, timestamp }: ActivityEntry): string {
  const isOld = Date.now() - new Date(timestamp).getTime() > WEEK_MS;
  return `/dashboard/audit?id=${encodeURIComponent(id)}${isOld ? '&range=all' : ''}`;
}

function Chevron() {
  return <ChevronRight className="h-4 w-4 flex-none text-[var(--color-text-tertiary)]" aria-hidden="true" />;
}

function plural(count: number, noun: string): string {
  return `${count.toLocaleString('en-US')} ${noun}${count === 1 ? '' : 's'}`;
}

function SkeletonRows({ count }: { count: number }) {
  return (
    <div aria-hidden="true" className="divide-y divide-[var(--color-border-primary)]">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex h-11 items-center px-4">
          <Skeleton width="55%" height={14} rounded="sm" />
        </div>
      ))}
    </div>
  );
}
