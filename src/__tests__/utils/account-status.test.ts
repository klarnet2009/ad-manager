import { describe, expect, it } from 'vitest';
import { buildAccountStatus } from '@/lib/utils/account-status';

function value(label: string, facts: ReturnType<typeof buildAccountStatus>) {
  return facts.find((row) => row.label === label)?.value;
}

describe('buildAccountStatus', () => {
  const lastSet = '2026-07-01T08:43:21.000Z';

  it('renders the net user facts for an enabled account that never expires', () => {
    const facts = buildAccountStatus(
      {
        enabled: true,
        accountExpires: null,
        pwdLastSet: lastSet,
        passwordNeverExpires: true,
        userAccountControl: 512,
      },
      { maxAgeDays: 42, minAgeDays: 1 },
    );

    expect(value('Account active', facts)).toBe('Yes');
    expect(value('Account expires', facts)).toBe('Never');
    expect(value('Password expires', facts)).toBe('Never');
    expect(value('Password required', facts)).toBe('Yes');
    expect(value('Password last set', facts)).not.toBe('Unknown');
    expect(value('Password last set', facts)).not.toBe('Never');
    expect(value('Password changeable', facts)).not.toBe('Never');
  });

  it('does not guess the ACL-based "cannot change password" option from userAccountControl', () => {
    const facts = buildAccountStatus({
      enabled: true,
      pwdLastSet: lastSet,
      userAccountControl: 512 | 0x0040,
    });

    expect(value('User may change password', facts)).toBeUndefined();
    expect(value('Password changeable', facts)).not.toBe('Never');
  });

  it('treats PASSWD_NOTREQD as password not required', () => {
    const facts = buildAccountStatus({
      enabled: true,
      userAccountControl: 512 | 0x0020,
    });
    expect(value('Password required', facts)).toBe('No');
  });

  it('shows must-change when pwdLastSet is missing and the flag is set', () => {
    const facts = buildAccountStatus({
      enabled: true,
      mustChangePassword: true,
      pwdLastSet: null,
    });
    expect(value('Password last set', facts)).toBe('Must change at next logon');
    expect(value('Password expires', facts)).toBe('At next logon');
  });
});

describe('accountState', () => {
  it('does not call an expired account active', async () => {
    const { accountState } = await import('@/lib/utils/account-status');
    const [past, future] = [new Date(Date.now() - 1000).toISOString(), new Date(Date.now() + 60_000).toISOString()];
    expect(accountState({ enabled: true, accountExpires: past })).toBe('expired');
    expect(accountState({ enabled: true, accountExpires: future })).toBe('active');
    expect(accountState({ enabled: true, accountExpires: null })).toBe('active');
    expect(accountState({ enabled: false, accountExpires: past })).toBe('disabled');
  });
});
