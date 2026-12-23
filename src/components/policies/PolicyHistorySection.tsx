'use client';

import { useState } from 'react';
import { splitPerson } from '@/app/dashboard/audit/audit-text';
import { Button, DateTime, ErrorState, SkeletonText } from '@/components/ui';
import { useGpoHistory } from '@/lib/query';
import { historyLines } from './policy-text';

const SHOWN_AT_FIRST = 8;

/** Who changed the policy in AD Manager, the latest change first. */
export default function PolicyHistorySection({ id }: { id: string }) {
  const history = useGpoHistory(id);
  const [isWhole, setIsWhole] = useState(false);
  const events = history.data ?? [];

  if (history.isLoading) return <SkeletonText lines={4} />;
  if (history.isError && !history.data) {
    return <ErrorState variant="compact" title="The history could not be loaded" message={history.error.message} onRetry={() => void history.refetch()} />;
  }
  return (
    <div>
      <p className="pb-2 text-pretty text-[var(--color-text-secondary)]">
        {events.length === 0 ? 'No changes made in AD Manager. ' : ''}Changes made in the Group Policy Management Console or PowerShell are not recorded here.
      </p>
      <ul>
        {(isWhole ? events : events.slice(0, SHOWN_AT_FIRST)).map((event) => (
          <li key={event.id} className="flex items-baseline justify-between gap-4 border-t border-[var(--color-border-subtle)] py-2">
            <div className="min-w-0">
              {historyLines(event).map((line) => (
                <p key={line} className="break-words">
                  {!event.success && <span className="text-[var(--color-tint-error-text)]">Failed: </span>}
                  {line}
                </p>
              ))}
              <p className="truncate text-xs text-[var(--color-text-tertiary)]" title={event.performedBy}>{splitPerson(event.performedBy).name}</p>
            </div>
            <span className="shrink-0 text-xs text-[var(--color-text-tertiary)]">
              <DateTime value={event.timestamp} />
            </span>
          </li>
        ))}
      </ul>
      {!isWhole && events.length > SHOWN_AT_FIRST && (
        <Button variant="ghost" size="sm" className="-ms-2.5" onClick={() => setIsWhole(true)}>
          Show all {events.length}
        </Button>
      )}
    </div>
  );
}
