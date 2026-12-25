/** What the address of the audit log means: the filters, the period, and the request for them. */

import type { FilterSpec, FilterValues } from '@/hooks/useListParams';
import type { AuditParams } from '@/lib/query/use-audit';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { actionLabel, splitPerson } from './audit-text';

export const FILTERS = {
  /** A preset over the filters. */
  view: ['sign-ins'],
  /** "24h", "30d" or "all". Without it, the last 7 days. */
  range: null,
  /** Days such as 2026-12-31, in the time zone of the browser. */
  from: null,
  to: null,
  action: null,
  actor: null,
  /** Objects of one type, or with `dn` everything about one object. */
  object: ['user', 'group', 'computer', 'ou', 'gpo'],
  dn: null,
  severity: ['info', 'warning', 'error', 'critical'],
  result: ['succeeded', 'failed'],
} as const satisfies FilterSpec;

export type AuditFilters = FilterValues<typeof FILTERS>;

export const OBJECTS = [
  { value: 'user', label: 'Users' },
  { value: 'group', label: 'Groups' },
  { value: 'computer', label: 'Computers' },
  { value: 'ou', label: 'OUs' },
  { value: 'gpo', label: 'Group Policies' },
] as const;

export const SEVERITIES = [
  { value: 'critical', label: 'Critical' },
  { value: 'error', label: 'Error' },
  { value: 'warning', label: 'Warning' },
  { value: 'info', label: 'Info' },
] as const;

export const RESULTS = [
  { value: 'succeeded', label: 'Succeeded' },
  { value: 'failed', label: 'Failed' },
] as const;

/* ---- Actions ---- */

export interface ActionChoice {
  /** The first code stands in the address. */
  value: string;
  label: string;
  codes: string[];
}

/** The Security log of a domain controller has names of its own for some actions, and one choice finds both. */
const action = (...codes: string[]): ActionChoice => ({ value: codes[0], label: actionLabel(codes[0]), codes });
const groupAction = (code: string) => action(code, `local_${code}`);

const SIGN_INS: ActionChoice[] = [
  action('login', 'login_success'),
  action('login_failed'),
  action('account_locked'),
  action('logout'),
  action('session_invalid'),
];

export const ACTION_GROUPS: { label: string; options: ActionChoice[] }[] = [
  { label: 'Sign-ins', options: SIGN_INS },
  {
    label: 'Users',
    options: [
      action('user_created'),
      action('user_modified'),
      action('user_password_reset', 'password_reset'),
      action('user_password_changed', 'password_change_attempt'),
      action('user_unlocked'),
      action('user_enabled'),
      action('user_disabled'),
      action('user_deleted'),
      action('groups_cloned'),
    ],
  },
  {
    label: 'Groups',
    options: [
      groupAction('group_member_added'),
      groupAction('group_member_removed'),
      groupAction('group_created'),
      groupAction('group_modified'),
      groupAction('group_deleted'),
    ],
  },
  {
    label: 'Computers',
    options: ['created', 'modified', 'enabled', 'disabled', 'deleted'].map((verb) => action(`computer_${verb}`)),
  },
  {
    label: 'OUs and policies',
    options: ['ou_created', 'ou_modified', 'ou_deleted', 'gpo_modified', 'gpo_linked', 'gpo_link_modified', 'gpo_unlinked'].map((code) =>
      action(code)
    ),
  },
  {
    label: 'Other',
    options: [
      action('object_moved', 'ou_moved', 'ds_object_moved'),
      action('system_created', 'ds_object_created', 'ds_object_undeleted'),
      action('system_modified', 'ds_object_modified'),
      action('export'),
      action('settings_modified'),
    ],
  },
];

/** The choice for a code in the address. A code without a choice of its own still works, for links from elsewhere. */
export function actionChoice(code: string | undefined): ActionChoice | undefined {
  if (!code || !/^[a-z_]{1,60}$/.test(code)) return undefined;
  return ACTION_GROUPS.flatMap((group) => group.options).find((option) => option.codes.includes(code)) ?? action(code);
}

/** The choices of a view. "Sign-ins" holds nothing else. */
export const actionGroups = (view: AuditFilters['view']) => (view === 'sign-ins' ? ACTION_GROUPS.slice(0, 1) : ACTION_GROUPS);

/* ---- Actors ---- */

/** The log uses fixed words where no person is known. They are searched as they are written. */
export const NOBODY: { value: string; label: string }[] = [
  { value: 'Active Directory', label: 'Not recorded' },
  { value: 'System', label: 'AD Manager' },
  { value: 'Unknown', label: 'Unknown' },
];

export const actorLabel = (actor: string): string =>
  NOBODY.find(({ value }) => value.toLowerCase() === actor.toLowerCase())?.label ?? actor;

/* ---- Period ---- */

const DEFAULT_DAYS = 7;
/** More than any log keeps. The server stops at the oldest event that it holds. */
const ALL_DAYS = 3650;
const PRESET_DAYS = [1, 7, 30, 90, 180, 365];

const rangeOf = (days: number) => (days === 1 ? '24h' : `${days}d`);
const daysOf = (range: string | undefined) =>
  range === 'all' ? ALL_DAYS : (PRESET_DAYS.find((days) => range === rangeOf(days)) ?? DEFAULT_DAYS);

export interface PeriodChoice {
  /** undefined is the default and stays out of the address. */
  value: string | undefined;
  days: number;
  label: string;
}

const daysLabel = (days: number) => (days === 1 ? 'Last 24 hours' : `Last ${days} days`);
const allLabel = (retentionDays: number | undefined) => (retentionDays ? `All ${retentionDays} days` : 'The whole log');

/** Only periods that the log can answer, and at the end everything it keeps. */
export function periodChoices(retentionDays: number | undefined): PeriodChoice[] {
  return [
    ...PRESET_DAYS.filter((days) => !retentionDays || days < retentionDays).map((days) => ({
      value: days === DEFAULT_DAYS ? undefined : rangeOf(days),
      days,
      label: daysLabel(days),
    })),
    { value: 'all', days: ALL_DAYS, label: allLabel(retentionDays) },
  ];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Start of a day in the time zone of the browser, or null when it is no date. */
export function dayStart(day: string | undefined): Date | null {
  const date = DAY.test(day ?? '') ? new Date(`${day}T00:00:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

const SHORT_DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The days that the person chose, when they make sense. */
export function chosenDays({ from, to }: Pick<AuditFilters, 'from' | 'to'>) {
  const start = dayStart(from);
  const end = dayStart(to);
  return (start || end) && !(start && end && start > end) ? { start, end } : null;
}

export function periodLabel(filters: AuditFilters, retentionDays?: number): string {
  const chosen = chosenDays(filters);
  if (chosen) {
    const [from, to] = [chosen.start, chosen.end].map((day) => day && SHORT_DAY.format(day));
    if (from && to) return from === to ? from : `${from} to ${to}`;
    return from ? `Since ${from}` : `Until ${to}`;
  }
  const days = daysOf(filters.range);
  return days === ALL_DAYS || (retentionDays && days >= retentionDays) ? allLabel(retentionDays) : daysLabel(days);
}

/** True for the period that shows when nothing is chosen. */
export const isDefaultPeriod = (filters: AuditFilters) => !chosenDays(filters) && daysOf(filters.range) === DEFAULT_DAYS;

/* ---- Request ---- */

export function auditParams(filters: AuditFilters, search: string): AuditParams {
  const signIns = filters.view === 'sign-ins';
  const chosen = chosenDays(filters);
  const choice = actionChoice(filters.action);
  const isOfView = !signIns || (choice && SIGN_INS.includes(choice));
  let period: AuditParams = { days: daysOf(filters.range) };
  if (chosen) {
    const end = chosen.end && new Date(chosen.end);
    end?.setHours(23, 59, 59, 999);
    period = { ...(chosen.start ? { from: chosen.start.toISOString() } : { days: ALL_DAYS }), ...(end && { to: end.toISOString() }) };
  }
  return {
    ...period,
    search: search || undefined,
    action: choice && isOfView ? choice.codes : signIns ? SIGN_INS.flatMap(({ codes }) => codes) : undefined,
    actor: filters.actor,
    dn: filters.dn,
    // Sign-ins are recorded as events of the system, so a type would hide them all.
    objectType: filters.dn || !filters.object || signIns ? undefined : [filters.object],
    severity: filters.severity && [filters.severity],
    success: filters.result && filters.result === 'succeeded',
    // The directory has no sign-ins to this app, so it is not asked for them.
    source: signIns ? 'app' : undefined,
  };
}

/** What narrows the log beside its period, in words, for the record of an export. */
export function filterText(filters: AuditFilters, search: string): string {
  return [
    filters.view === 'sign-ins' && 'Sign-ins',
    filters.action && `Action: ${actionChoice(filters.action)?.label ?? filters.action}`,
    filters.actor && `Actor: ${actorLabel(filters.actor)}`,
    filters.dn
      ? `Object: ${rdnValue(filters.dn) || filters.dn}`
      : filters.object && filters.view !== 'sign-ins' && `Object: ${OBJECTS.find(({ value }) => value === filters.object)?.label}`,
    filters.severity && `Severity: ${SEVERITIES.find(({ value }) => value === filters.severity)?.label}`,
    filters.result && `Result: ${RESULTS.find(({ value }) => value === filters.result)?.label}`,
    search && `Search: ${search}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The empty list, in one sentence: "No critical events match “anna” in the last 7 days". */
export function emptyText(filters: AuditFilters, search: string, retentionDays?: number): string {
  const { view, action, actor, dn, severity, result } = filters;
  const signIns = view === 'sign-ins';
  const object = signIns ? undefined : OBJECTS.find(({ value }) => value === filters.object)?.label;
  const count = [action, actor, dn || object, severity, result].filter(Boolean).length;
  // More than two make a sentence that nobody reads, and they stand above the list anyway.
  const isNamed = count <= 2;

  const label = periodLabel(filters, retentionDays);
  const chosen = chosenDays(filters);
  const when = !chosen
    ? label.startsWith('Last') ? `in the ${label.toLowerCase()}` : 'in the whole log'
    : chosen.start && chosen.end ? `${label.includes(' to ') ? 'from' : 'on'} ${label}` : label.replace(/^./, (first) => first.toLowerCase());

  return [
    'No',
    isNamed && severity,
    isNamed && result && (result === 'failed' ? 'failed' : 'successful'),
    signIns ? 'sign-ins' : 'events',
    isNamed && action && `with the action “${actionChoice(action)?.label ?? action}”`,
    isNamed && (dn || object) && `for ${dn ? rdnValue(dn) || dn : object!.replace(/^(User|Group|Computer)s$/, (word) => word.toLowerCase())}`,
    isNamed && actor && `by ${splitPerson(actorLabel(actor)).name}`,
    search && `match “${search}”`,
    !isNamed && `with these ${count} filters`,
    when,
  ]
    .filter(Boolean)
    .join(' ');
}
