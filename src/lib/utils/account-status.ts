/**
 * Facts about an account, derived from the user row + domain password policy.
 */

import { formatDateTime, parseAdTime } from './ad-time';

const MS_PER_DAY = 86_400_000;
const UNKNOWN = '—';

export interface AccountStatusSource {
  enabled?: boolean;
  accountExpires?: string | Date | null;
  pwdLastSet?: string | Date | null;
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  userAccountControl?: number;
}

/** A field that is absent is unknown: the policy is still loading or could not be read. */
export interface PasswordPolicySource {
  /** null when the domain sets no maximum age. */
  maxAgeDays?: number | null;
  minAgeDays?: number;
}

export type PasswordExpiry =
  | { kind: 'unknown' }
  | { kind: 'never' }
  | { kind: 'next-logon' }
  | { kind: 'at'; date: Date; expired: boolean };

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

/** When the password expires. "never" only for the flag on the account or a policy without a maximum age. */
export function passwordExpiry(user: AccountStatusSource, policy: PasswordPolicySource = {}): PasswordExpiry {
  if (user.mustChangePassword) return { kind: 'next-logon' };
  if (user.passwordNeverExpires) return { kind: 'never' };
  if (policy.maxAgeDays === undefined) return { kind: 'unknown' };
  if (policy.maxAgeDays === null || policy.maxAgeDays <= 0) return { kind: 'never' };
  const lastSet = parseAdTime(user.pwdLastSet);
  if (!lastSet) return { kind: 'unknown' };
  const date = addDays(lastSet, policy.maxAgeDays);
  return { kind: 'at', date, expired: date.getTime() <= Date.now() };
}

/** The same fact as text: "22 Dec 2026, 21:55", "Never", "At next logon" or "—". */
export function passwordExpiryText(user: AccountStatusSource, policy?: PasswordPolicySource): string {
  const expiry = passwordExpiry(user, policy);
  switch (expiry.kind) {
    case 'at':
      return formatDateTime(expiry.date);
    case 'never':
      return 'Never';
    case 'next-logon':
      return 'At next logon';
    default:
      return UNKNOWN;
  }
}

/**
 * What the account can do now. An enabled account past its expiry date cannot sign in.
 * @deprecated It does not know a lockout. Use `userState`, or `accountState` of a `UserRow`.
 */
export function accountState(user: { enabled?: boolean; accountExpires?: string | Date | null }): 'active' | 'expired' | 'disabled' {
  if (!user.enabled) return 'disabled';
  return user.accountExpires && new Date(user.accountExpires).getTime() <= Date.now() ? 'expired' : 'active';
}

export type AccountState = 'active' | 'locked' | 'expired' | 'disabled';

/** The one state to show. A lockout matters only for an account that could sign in otherwise. */
export function userState(user: {
  enabled?: boolean;
  accountExpires?: string | Date | null;
  lockedAt?: string | Date | null;
}): AccountState {
  const state = accountState(user);
  return state === 'active' && user.lockedAt ? 'locked' : state;
}

const DAY = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' });

/**
 * The last day on which the account works, as a date field holds it ("2026-12-31"),
 * or '' without an end. AD stores the first moment after it, and so does ADUC.
 */
export function lastAccountDay(expires: string | null | undefined): string {
  const end = parseAdTime(expires);
  if (!end) return '';
  const last = new Date(end.getTime() - 1);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`;
}

/** The end of that day in the time zone of the browser, as ISO time. '' stays ''. */
export function endOfAccountDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return day ? new Date(year, month - 1, date + 1).toISOString() : '';
}

/** "End of 31 Dec 2026", or the exact time when the account ends within a day. */
export function accountEndText(expires: string | null | undefined): string {
  const end = parseAdTime(expires);
  if (!end) return 'Never';
  const isMidnight = end.getHours() === 0 && end.getMinutes() === 0;
  return isMidnight ? `End of ${DAY.format(new Date(end.getTime() - 1))}` : formatDateTime(end);
}

/** From when the person may change the password again: the policy asks for a minimum age. */
export function passwordChangeableText(user: AccountStatusSource, policy: PasswordPolicySource = {}): string {
  const lastSet = parseAdTime(user.pwdLastSet);
  if (!lastSet) return 'Now';
  if (policy.minAgeDays === undefined) return UNKNOWN;
  const from = addDays(lastSet, policy.minAgeDays);
  return from.getTime() <= Date.now() ? 'Now' : formatDateTime(from);
}
