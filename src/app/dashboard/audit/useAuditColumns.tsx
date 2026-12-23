'use client';

import { Fragment, useMemo } from 'react';
import { Badge, type TableColumn } from '@/components/ui';
import type { AuditEvent } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { isPerson, splitPerson } from './audit-text';
import { AUDIT_COLUMNS } from './columns';
import { describe, eventNote, eventSentence, outcome } from './event';

const TIME = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium' });

/** Who did what to whom, with the names in stronger type. */
export function EventSentence({ event }: { event: AuditEvent }) {
  const { actor, parts } = describe(event);
  const name = 'font-medium text-[var(--color-text-primary)]';
  return (
    <>
      {actor && (
        <>
          <span className={name}>{splitPerson(actor).name}</span>{' '}
        </>
      )}
      {parts.map((part, index) =>
        typeof part === 'string' ? <Fragment key={index}>{part}</Fragment> : <span key={index} className={name}>{part.name}</span>
      )}
    </>
  );
}

export function OutcomeBadge({ event, size = 'xs' }: { event: AuditEvent; size?: 'xs' | 'sm' }) {
  const text = outcome(event);
  return text && <Badge variant="error" size={size}>{text}</Badge>;
}

const CELLS: Record<string, TableColumn<AuditEvent>['render']> = {
  timestamp: (_value, event) => {
    const person = isPerson(event.performedBy) ? splitPerson(event.performedBy).logonName : null;
    return (
      <>
        <time dateTime={event.timestamp} title={formatDateTime(event.timestamp, '', true)}>
          {TIME.format(new Date(event.timestamp))}
        </time>
        {person && <span className="md:hidden"> · {person}</span>}
      </>
    );
  },
  action: (_value, event) => (
    <span className="flex min-w-0 items-center gap-2 font-normal text-[var(--color-text-secondary)]">
      <span title={eventSentence(event)} className="truncate max-md:line-clamp-2 max-md:whitespace-normal">
        <EventSentence event={event} />
      </span>
      <OutcomeBadge event={event} />
    </span>
  ),
  details: (_value, event) => {
    const note = eventNote(event);
    return note && <span title={note} className="text-[var(--color-text-tertiary)]">{note}</span>;
  },
  severity: (severity: string) => severity.charAt(0).toUpperCase() + severity.slice(1),
  performedBy: (performedBy: string) =>
    isPerson(performedBy) ? (
      <span className="font-mono text-xs" title={performedBy}>{splitPerson(performedBy).logonName}</span>
    ) : (
      <span className="text-[var(--color-text-tertiary)]" title="The log does not know who it was">—</span>
    ),
  ipAddress: (address?: string) =>
    address ? <span className="font-mono text-xs">{address}</span> : <span className="text-[var(--color-text-tertiary)]">—</span>,
};

const COLUMNS = AUDIT_COLUMNS.map((column) => ({ ...column, render: CELLS[column.key] }));

export function useAuditColumns(filterVisibleColumns: <T extends { key: string }>(columns: T[]) => T[]) {
  return useMemo(() => filterVisibleColumns(COLUMNS), [filterVisibleColumns]);
}

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** The heading above the events of one day: "Today, Wednesday 23 December 2026". */
export function dayLabel(event: AuditEvent, now = new Date()): string {
  const date = new Date(event.timestamp);
  const day = DAY.format(date).replace(',', '');
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return `Today, ${day}`;
  return date.toDateString() === yesterday.toDateString() ? `Yesterday, ${day}` : day;
}
