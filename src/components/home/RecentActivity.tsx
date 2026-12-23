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
            {/* Two lines beside what waits, and one line with the time at the end when the list has the whole width. */}
            <span className="block py-2.5 @xl/workspace:group-has-data-quiet/home:flex @xl/workspace:group-has-data-quiet/home:items-center @xl/workspace:group-has-data-quiet/home:gap-4 @xl/workspace:group-has-data-quiet/home:py-0">
              <span className="line-clamp-2 text-sm break-words text-[var(--color-text-secondary)] @xl/workspace:group-has-data-quiet/home:line-clamp-1 @xl/workspace:group-has-data-quiet/home:flex-1"><EventSentence event={event} /></span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)] @xl/workspace:group-has-data-quiet/home:mt-0 @xl/workspace:group-has-data-quiet/home:shrink-0 @xl/workspace:group-has-data-quiet/home:flex-row-reverse @xl/workspace:group-has-data-quiet/home:gap-3">
                <DateTime value={event.timestamp} />
                {times > 1 && <span className="tabular-nums"><span aria-hidden="true" className="@xl/workspace:group-has-data-quiet/home:hidden">· </span>{times} times</span>}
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
    // The sentence does not name an unknown account or policy, and two of them are not one that repeats.
    const text = `${event.success} ${event.objectName} ${eventSentence(event)}`;
    const last = groups.at(-1);
    if (last?.text === text) last.times += 1;
    else groups.push({ event, text, times: 1 });
  }
  return groups;
}
