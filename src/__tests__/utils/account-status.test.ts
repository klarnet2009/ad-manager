import { describe, expect, it } from 'vitest';
import {
  accountEndText,
  accountState,
  endOfAccountDay,
  lastAccountDay,
  passwordChangeableText,
  passwordExpiryText,
  userState,
} from '@/lib/utils/account-status';

describe('accountState', () => {
  it('does not call an expired account active', () => {
    const [past, future] = [new Date(Date.now() - 1000).toISOString(), new Date(Date.now() + 60_000).toISOString()];
    expect(accountState({ enabled: true, accountExpires: past })).toBe('expired');
    expect(accountState({ enabled: true, accountExpires: future })).toBe('active');
    expect(accountState({ enabled: true, accountExpires: null })).toBe('active');
    expect(accountState({ enabled: false, accountExpires: past })).toBe('disabled');
  });
});

describe('password expiry', () => {
  const user = { enabled: true, pwdLastSet: '2026-07-01T08:43:21.000Z', userAccountControl: 512 };

  it('is unknown, not "Never", while the policy is unknown', () => {
    expect(passwordExpiryText(user, undefined)).toBe('—');
  });

  it('is "Never" for a policy without a maximum age and for the flag on the account', () => {
    expect(passwordExpiryText(user, { maxAgeDays: null })).toBe('Never');
    expect(passwordExpiryText({ ...user, passwordNeverExpires: true }, undefined)).toBe('Never');
  });

  it('is a date when both are known, and unknown without the date of the last change', () => {
    expect(passwordExpiryText(user, { maxAgeDays: 42 })).toMatch(/^12 Aug 2026/);
    expect(passwordExpiryText({ enabled: true }, { maxAgeDays: 42 })).toBe('—');
  });

  it('is at the next logon when the password must be changed', () => {
    expect(passwordExpiryText({ ...user, mustChangePassword: true, pwdLastSet: null }, { maxAgeDays: 42 })).toBe('At next logon');
  });
});

describe('when the password can be changed', () => {
  const lastSet = new Date(Date.now() - 3_600_000).toISOString();

  it('is unknown without the policy, and "Now" once the minimum age is over', () => {
    expect(passwordChangeableText({ pwdLastSet: lastSet })).toBe('—');
    expect(passwordChangeableText({ pwdLastSet: lastSet }, { minAgeDays: 0 })).toBe('Now');
    expect(passwordChangeableText({ pwdLastSet: lastSet }, { minAgeDays: 1 })).toMatch(/\d{4}, \d\d:\d\d$/);
  });
});

describe('userState', () => {
  const lockedAt = '2026-07-01T08:43:21.000Z';

  it('shows a lockout only for an account that could sign in otherwise', () => {
    expect(userState({ enabled: true, lockedAt })).toBe('locked');
    expect(userState({ enabled: false, lockedAt })).toBe('disabled');
    expect(userState({ enabled: true, lockedAt, accountExpires: '2020-01-01T00:00:00Z' })).toBe('expired');
    expect(userState({ enabled: true })).toBe('active');
  });
});

describe('the last day of an account', () => {
  it('comes back as it was entered, and is stored as the first moment after it', () => {
    for (const day of ['2026-12-31', '2028-02-29', '2026-03-29', '2026-10-25']) {
      const stored = endOfAccountDay(day);
      expect(lastAccountDay(stored)).toBe(day);
      expect(new Date(stored).getHours()).toBe(0);
      expect(new Date(stored).getTime()).toBeGreaterThan(new Date(`${day}T23:59:59`).getTime());
    }
    expect(accountEndText(endOfAccountDay('2026-12-31'))).toBe('End of 31 Dec 2026');
  });

  it('is empty for an account without an end', () => {
    expect(lastAccountDay(null)).toBe('');
    expect(endOfAccountDay('')).toBe('');
    expect(accountEndText(null)).toBe('Never');
  });

  it('names the time of an end within a day', () => {
    const noon = new Date(2026, 11, 31, 12, 30).toISOString();
    expect(lastAccountDay(noon)).toBe('2026-12-31');
    expect(accountEndText(noon)).toBe('31 Dec 2026, 12:30');
  });
});
