/** What the list, the inspector and the export read from an audit event. */

import type { AuditEvent } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { rdnType, rdnValue } from '@/lib/utils/dn-helpers';
import { auditExportColumns, type ExportColumn } from '@/lib/utils/export';
import { actionLabel, describeEvent } from './audit-text';

/** AD Manager saw it in the directory, where the author is not stored. Such an event has no page of its own. */
export const isFromDirectory = (event: Pick<AuditEvent, 'id'>) => !/^\d+$/.test(event.id);

export const describe = (event: AuditEvent) => describeEvent({ ...event, failed: !event.success });

export function eventSentence(event: AuditEvent): string {
  const { actor, text } = describe(event);
  return actor ? `${actor} ${text}` : text;
}

/** The server writes this when nobody gave a reason. */
export const givenReason = ({ reason }: AuditEvent) => (reason?.startsWith('Administrative action:') ? undefined : reason);

/** The text that the server wrote, without what stands elsewhere in the inspector. */
export function logText({ details, id }: AuditEvent): string | undefined {
  if (!details || isFromDirectory({ id }) || details.startsWith('Modified attributes:')) return undefined;
  return details.replace(/ \(Reason: .*\)$/, '');
}

/** Exceptions only. The name of a refused sign-in already says that it failed. */
export function outcome(event: AuditEvent): 'Critical' | 'Failed' | null {
  if (event.severity === 'critical') return 'Critical';
  return event.success || event.action === 'login_failed' || event.action === 'session_invalid' ? null : 'Failed';
}

/** Beside the sentence: what it does not say yet. */
export function eventNote(event: AuditEvent): string | undefined {
  if (!event.success) return event.errorMessage || event.details;
  const attributes = event.action.endsWith('_modified') ? Object.keys(event.changes ?? {}) : [];
  if (attributes.length > 0) return attributes.map(attributeName).join(', ');
  return givenReason(event) ?? (['export', 'bulk_operation'].includes(event.action) ? event.details : undefined);
}

/* ---- Links ---- */

const PAGES: Partial<Record<AuditEvent['objectType'], { noun: string; href: (dn: string) => string }>> = {
  user: { noun: 'user', href: (dn) => `/dashboard/users?id=${encodeURIComponent(dn)}` },
  group: { noun: 'group', href: (dn) => `/dashboard/groups?id=${encodeURIComponent(dn)}` },
  computer: { noun: 'computer', href: (dn) => `/dashboard/computers?id=${encodeURIComponent(dn)}` },
  ou: { noun: 'OU', href: (dn) => `/dashboard/structure?ou=${encodeURIComponent(dn)}` },
  gpo: { noun: 'policy', href: (dn) => `/dashboard/policies?id=${rdnValue(dn).replace(/[{}]/g, '').toLowerCase()}` },
};

/** A sign-in is recorded as an event of the system, but its object is a person. */
const typeOf = ({ action, objectType }: AuditEvent) =>
  objectType === 'system' && ['login', 'login_success', 'login_failed', 'logout', 'session_invalid'].includes(action) ? 'user' : objectType;

/** The DN that the object has now, or the last one that this event knows when it was deleted since. */
export const latestDn = ({ currentDn, objectDn }: AuditEvent): string | undefined => currentDn ?? objectDn;

/** Where the object is now. null when it is gone, was never made, or has no page. */
export function objectLink(event: AuditEvent): { label: string; href: string } | null {
  const page = PAGES[typeOf(event)];
  const dn = latestDn(event);
  if (!page || !dn || event.currentDn === null || (event.success ? event.action.endsWith('_deleted') : event.action.endsWith('_created'))) return null;
  return { label: `Open ${page.noun}`, href: page.href(dn) };
}

export const linkTo = (type: 'user' | 'group' | 'ou', dn: string): string | undefined =>
  type === 'ou' && rdnType(dn) !== 'OU' ? undefined : PAGES[type]!.href(dn);

/* ---- Changed attributes ---- */

/** Fields of the server that stand for one attribute of AD, by the name that people know from ADUC and PowerShell. */
const ATTRIBUTES: Record<string, string> = { accountExpiresAt: 'accountExpires', lockedAt: 'lockoutTime' };
export const attributeName = (field: string): string => ATTRIBUTES[field] ?? field;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const IS_DN = /^(CN|OU|DC)=.+,DC=/i;

/** One value of an attribute, for reading. A DN becomes the name of its object. */
function readable(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (ISO_TIME.test(text)) return formatDateTime(text, text, true);
  return IS_DN.test(text) ? rdnValue(text) : text;
}

/** An empty list means that the attribute has no value. */
export function changeValues(value: unknown): { text: string; full: string }[] {
  return [value ?? []]
    .flat()
    .filter((one) => one !== null && one !== undefined && one !== '')
    .map((one) => ({ text: readable(one), full: typeof one === 'object' ? JSON.stringify(one) : String(one) }));
}

/* ---- Export ---- */

/** The columns of the file, in the words of the screen, with the sentence and what the event says about a second object. */
export const EXPORT_COLUMNS: ExportColumn[] = [
  ...auditExportColumns.flatMap((column): ExportColumn[] => {
    if (column.key !== 'action') return [column];
    return [
      { ...column, transform: actionLabel },
      { key: 'event', header: 'Event', transform: (_value, event: AuditEvent) => eventSentence(event) },
    ];
  }),
  { key: 'reason', header: 'Reason', transform: (_value, event: AuditEvent) => givenReason(event) ?? '' },
  {
    key: 'related',
    header: 'Related DN',
    transform: (_value, { group, member, newDn, linkedTo, copiedFrom, objectDn }: AuditEvent) =>
      [group?.dn, member?.dn, linkedTo?.dn, copiedFrom?.dn, newDn].filter((dn) => dn && dn !== objectDn).join('; '),
  },
];
