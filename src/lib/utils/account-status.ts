/**
 * net user-style account facts derived from the user row + domain password policy.
 */

import { formatDateTime, parseAdTime } from './ad-time';

const PASSWD_NOTREQD = 0x0020;
const MS_PER_DAY = 86_400_000;

export interface AccountStatusSource {
  enabled?: boolean;
  accountExpires?: string | Date | null;
  pwdLastSet?: string | Date | null;
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  userAccountControl?: number;
}

export interface PasswordPolicySource {
  maxAgeDays?: number | null;
  minAgeDays?: number;
}

export interface StatusFact {
  label: string;
  value: string;
}

function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No';
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

function dateOrNever(value: unknown): string {
  return parseAdTime(value) ? formatDateTime(value, 'Never') : 'Never';
}

export function buildAccountStatus(
  user: AccountStatusSource,
  policy: PasswordPolicySource = {},
): StatusFact[] {
  const pwdLastSet = parseAdTime(user.pwdLastSet);
  const domainNeverExpires = policy.maxAgeDays == null || policy.maxAgeDays <= 0;
  const passwordNeverExpires = Boolean(user.passwordNeverExpires) || domainNeverExpires;
  const passwordRequired =
    user.userAccountControl == null
      ? true
      : (user.userAccountControl & PASSWD_NOTREQD) === 0;

  let passwordLastSet = 'Unknown';
  if (user.mustChangePassword && !pwdLastSet) {
    passwordLastSet = 'Must change at next logon';
  } else if (pwdLastSet) {
    passwordLastSet = formatDateTime(pwdLastSet, 'Unknown');
  }

  let passwordExpires = 'Never';
  if (user.mustChangePassword) {
    passwordExpires = 'At next logon';
  } else if (!passwordNeverExpires && pwdLastSet && policy.maxAgeDays) {
    passwordExpires = formatDateTime(addDays(pwdLastSet, policy.maxAgeDays), 'Never');
  }

  let passwordChangeable = 'Now';
  if (pwdLastSet) {
    passwordChangeable = formatDateTime(addDays(pwdLastSet, policy.minAgeDays ?? 0), 'Now');
  }

  return [
    { label: 'Account active', value: yesNo(user.enabled ?? true) },
    { label: 'Account expires', value: dateOrNever(user.accountExpires) },
    { label: 'Password last set', value: passwordLastSet },
    { label: 'Password expires', value: passwordExpires },
    { label: 'Password changeable', value: passwordChangeable },
    { label: 'Password required', value: yesNo(passwordRequired) },
  ];
}

/** What the account can do now. An enabled account past its expiry date cannot sign in. */
export function accountState(user: { enabled?: boolean; accountExpires?: string | Date | null }): 'active' | 'expired' | 'disabled' {
  if (!user.enabled) return 'disabled';
  return user.accountExpires && new Date(user.accountExpires).getTime() <= Date.now() ? 'expired' : 'active';
}
