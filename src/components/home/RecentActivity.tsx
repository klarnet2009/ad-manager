'use client';

import { ACTION_GROUPS } from '@/app/dashboard/audit/filters';
import { eventSentence } from '@/app/dashboard/audit/event';
import { EventSentence, OutcomeBadge } from '@/app/dashboard/audit/useAuditColumns';
import LoadFailure from '@/components/layout/LoadFailure';
import { DateTime } from '@/components/ui';
import { useAuditList } from '@/lib/query';
import type { AuditEvent } from '@/lib/types/dto';
import { HomeRow, HomeSkeleton } from './HomeList';

const SHOWN = 8;
/** Every action of AD Manager except routine sign-ins, which would push all changes out of a short list. */
const ACTIONS = ['login_failed', 'account_locked', ...ACTION_GROUPS.slice(1).flatMap(({ options }) => options.map(({ value }) => value))];

/** The last changes and refused sign-ins, as sentences. Repeats in a row take one line. */
export default function RecentActivity() {
  const log = useAuditList({ days: 30, source: 'app', action: ACTIONS });
  if (log.isLoading) return <HomeSkeleton rows={6} twoLines />;
  if (log.failed === 'list') return <LoadFailure text="Activity could not be read." onRetry={log.retry} />;
  if (log.rows.length === 0) {
    return (
      <p className="py-3 text-sm text-pretty text-[var(--color-text-secondary)]">
        No changes in the last 30 days. What people change in AD Manager and refused sign-ins appear here.
      </p>
    );
  }
  return (
    <>
      <ul>
        {foldRepeats(log.rows).slice(0, SHOWN).map(({ event, times }) => (
          <HomeRow key={event.id} href={`/dashboard/audit?id=${encodeURIComponent(event.id)}`}>
            <span className="block py-2.5">
              <span className="line-clamp-2 text-sm break-words text-[var(--color-text-secondary)]"><EventSentence event={event} /></span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)]">
                <DateTime value={event.timestamp} />
                {times > 1 && <span className="tabular-nums">· {times} times</span>}
                <OutcomeBadge event={event} />
              </span>
            </span>
          </HomeRow>
        ))}
      </ul>
      {log.error && <LoadFailure text="Activity could not be read again. It may be out of date." onRetry={log.retry} />}
    </>
  );
}

function foldRepeats(events: AuditEvent[]) {
  const groups: { event: AuditEvent; text: string; times: number }[] = [];
  for (const event of events) {
    const text = `${event.success} ${eventSentence(event)}`;
    const last = groups.at(-1);
    if (last?.text === text) last.times += 1;
    else groups.push({ event, text, times: 1 });
  }
  return groups;
}
