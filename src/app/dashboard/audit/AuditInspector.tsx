'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Box, Download, Folder, LogIn, Monitor, ScrollText, User, UsersRound, type LucideIcon } from 'lucide-react';
import { Alert, Button, EmptyState, ErrorState, InlineRow, InlineText, Inspector, Skeleton } from '@/components/ui';
import { buttonClasses, LINK } from '@/components/ui/classes';
import { useAuditEvent } from '@/lib/query';
import type { AuditEvent } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { accountFingerprint, actionLabel, isPerson, isUnknownPolicy, UNATTRIBUTED_ACTOR } from './audit-text';
import { attributeName, changeValues, givenReason, latestDn, linkTo, logText, objectLink } from './event';
import { actorLabel } from './filters';
import { EventSentence, OutcomeBadge } from './useAuditColumns';

const ICONS: Partial<Record<AuditEvent['objectType'], LucideIcon>> = {
  user: User,
  group: UsersRound,
  computer: Monitor,
  ou: Folder,
  gpo: ScrollText,
};

function iconOf({ action, objectType }: AuditEvent): ReactNode {
  const Icon = action === 'export' ? Download : /^(login|logout|session|account_locked)/.test(action) ? LogIn : (ICONS[objectType] ?? Box);
  return <Icon />;
}

export interface AuditInspectorProps {
  id: string | null;
  /** The event of the list. An older one is read by its number. */
  row?: AuditEvent;
  isListLoading: boolean;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  /** Shows only the events of an object or of a person, over the whole log. */
  onHistory: (filter: { dn: string } | { actor: string }) => void;
}

/** One event beside the log: what happened, what changed, and everything that identifies it. */
export default function AuditInspector({ id, row, isListLoading, onClose, onPrevious, onNext, onHistory }: AuditInspectorProps) {
  const detail = useAuditEvent(row ? null : id);
  const event = row ?? detail.event;
  const frame = { open: !!id, onClose, objectKey: id ?? undefined, onPrevious, onNext };

  if (!event) {
    const { error } = detail;
    const isWaiting = detail.isLoading || (isListLoading && !error);
    return (
      <Inspector {...frame} title="Audit event">
        {isWaiting ? (
          <div className="space-y-3 pt-1">
            <Skeleton width="80%" height={12} />
            <Skeleton width={128} height={10} />
          </div>
        ) : error && error.code !== 'not_found' ? (
          <ErrorState title="This event could not be loaded" message={error.message} onRetry={() => void detail.refetch()} variant="compact" />
        ) : (
          <EmptyState
            variant="compact"
            title="This event is not here"
            description={
              error
                ? 'It is older than the log keeps.'
                : 'AD Manager reads changes made elsewhere from the directory, and the list does not show this one. Choose a longer period or clear the filters.'
            }
          />
        )}
      </Inspector>
    );
  }

  const link = objectLink(event);
  const changes = Object.entries(event.changes ?? {});
  const hasActor = isPerson(event.performedBy);
  const isOwn = !!event.objectDn && event.objectDn === event.performedByDn;

  return (
    <Inspector {...frame} icon={iconOf(event)} title={actionLabel(event.action)} badge={<OutcomeBadge event={event} size="sm" />} subtitle={formatDateTime(event.timestamp, '—', true)}>
      <p className="pt-1 text-[0.9375rem] leading-6 text-pretty break-words text-[var(--color-text-secondary)]">
        <EventSentence event={event} />
      </p>

      {!event.success && event.errorMessage && (
        <Alert variant="error" className="mt-3" title="Why it failed" description={event.errorMessage} />
      )}

      <div className="flex min-h-4 flex-wrap gap-1.5 not-empty:py-4">
        {link && (
          <Link href={link.href} className={buttonClasses({ variant: 'outline', size: 'sm' })}>
            {link.label}
          </Link>
        )}
        {event.objectDn && !isOwn && (
          <Button variant="outline" size="sm" onClick={() => onHistory({ dn: latestDn(event)! })}>
            Object history
          </Button>
        )}
        {hasActor && (
          <Button variant="outline" size="sm" onClick={() => onHistory({ actor: event.performedBy })}>
            Actor history
          </Button>
        )}
      </div>

      {changes.length > 0 && (
        <Section title="Changed attributes">
          <Changes changes={changes} />
        </Section>
      )}
      <Section title="Details">
        <Details event={event} />
      </Section>
      <Section title="Identifiers">
        <Identifiers event={event} />
      </Section>
    </Inspector>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="-mx-5 border-t border-[var(--color-border-primary)] px-5 py-4">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Changes({ changes }: { changes: [string, { old: unknown; new: unknown }][] }) {
  return (
    <table className="w-full table-fixed text-start">
      <thead className="text-xs text-[var(--color-text-tertiary)]">
        <tr>
          <th scope="col" className="w-32 pb-1.5 text-start font-medium">Attribute</th>
          <th scope="col" className="pb-1.5 ps-2 text-start font-medium">Before</th>
          <th scope="col" className="pb-1.5 ps-2 text-start font-medium">After</th>
        </tr>
      </thead>
      <tbody>
        {changes.map(([attribute, change]) => (
          <tr key={attribute} className="border-t border-[var(--color-border-subtle)] align-top">
            <th scope="row" className="py-2 pe-1 text-start font-mono text-xs leading-5 font-normal break-words text-[var(--color-text-secondary)]">
              {attributeName(attribute)}
            </th>
            <td className="py-2 ps-2 text-[var(--color-text-secondary)]"><Values value={change.old} /></td>
            <td className="py-2 ps-2"><Values value={change.new} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Values({ value }: { value: unknown }) {
  const values = changeValues(value);
  if (values.length === 0) return <span className="text-[var(--color-text-tertiary)]">Empty</span>;
  return values.map(({ text, full }, index) => (
    <span key={index} title={full === text ? undefined : full} className="block break-words tabular-nums">
      {text}
    </span>
  ));
}

function Details({ event }: { event: AuditEvent }) {
  const { performedBy, group, linkedTo, copiedFrom } = event;
  const related = [
    { label: 'Group', value: group, href: group && linkTo('group', group.dn) },
    { label: 'Linked to', value: linkedTo, href: linkedTo && linkTo('ou', linkedTo.dn) },
    { label: 'Copied from', value: copiedFrom, href: copiedFrom && linkTo('user', copiedFrom.dn) },
  ];
  return (
    <>
      <InlineRow label="Actor">
        <InlineText>{isPerson(performedBy) ? performedBy : actorLabel(performedBy)}</InlineText>
        {performedBy === UNATTRIBUTED_ACTOR && (
          <p className="ps-2 pb-1 text-xs text-pretty text-[var(--color-text-secondary)]">
            AD Manager saw this change in the directory, and AD does not store who made it.
          </p>
        )}
      </InlineRow>
      {related.map(({ label, value, href }) =>
        value ? (
          <InlineRow key={label} label={label}>
            <InlineText>
              {href ? (
                <Link href={href} className={LINK}>{value.name}</Link>
              ) : (
                value.name
              )}
            </InlineText>
          </InlineRow>
        ) : null
      )}
      {givenReason(event) && <InlineRow label="Reason"><InlineText>{givenReason(event)}</InlineText></InlineRow>}
      {logText(event) && <InlineRow label="Log text"><InlineText>{logText(event)}</InlineText></InlineRow>}
      <InlineRow label="Severity">
        <InlineText>{event.severity.charAt(0).toUpperCase() + event.severity.slice(1)}</InlineText>
      </InlineRow>
      <InlineRow label="Source IP">
        <InlineText mono copy={event.ipAddress ? { value: event.ipAddress, label: 'Copy source IP' } : undefined}>{event.ipAddress}</InlineText>
      </InlineRow>
      {event.userAgent && <InlineRow label="Browser"><InlineText>{event.userAgent}</InlineText></InlineRow>}
    </>
  );
}

function Identifiers({ event }: { event: AuditEvent }) {
  const { objectDn, performedByDn, group, member, linkedTo, copiedFrom, newDn } = event;
  const rows = [
    { label: 'Object DN', value: objectDn },
    { label: 'Policy ID', value: isUnknownPolicy(event) ? event.objectName : undefined },
    { label: 'Account fingerprint', value: accountFingerprint(event.objectName) },
    { label: 'New DN', value: newDn },
    { label: 'Group DN', value: group?.dn },
    { label: 'Member DN', value: member?.dn },
    { label: 'Linked to DN', value: linkedTo?.dn },
    { label: 'Copied from DN', value: copiedFrom?.dn },
    { label: 'Actor DN', value: performedByDn },
    { label: 'Event ID', value: event.id },
  ];
  return rows
    // The object of a membership change is its group or its member, and one line is enough.
    .filter(({ value }, index) => value && rows.findIndex((other) => other.value === value) === index)
    .map(({ label, value }) => (
      <InlineRow key={label} label={label}>
        <InlineText mono copy={{ value: value!, label: `Copy ${label[0].toLowerCase()}${label.slice(1)}` }}>{value}</InlineText>
      </InlineRow>
    ));
}
