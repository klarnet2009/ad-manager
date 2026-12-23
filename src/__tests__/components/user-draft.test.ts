import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { addAlias, aliasError, makePrimary, removeAlias } from '@/components/users/aliases';
import { useUserDraft } from '@/components/users/useUserDraft';
import { toUserRow } from '@/lib/types/dto';
import { updateUserBodySchema } from '@/lib/utils/input-validator';

const SALES = 'CN=Sales,OU=Groups,DC=example,DC=com';
const IT = 'CN=IT,OU=Groups,DC=example,DC=com';
/** What the directory sends, with attributes that the update refuses. */
const jane = toUserRow({
  dn: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
  cn: 'Jane Roe',
  objectClass: ['top', 'user'],
  objectSid: 'S-1-5-21-1',
  samAccountName: 'jane',
  displayName: 'Jane Roe',
  givenName: 'Jane',
  mail: 'jane@example.com',
  userPrincipalName: 'jane@example.com',
  proxyAddresses: ['SMTP:jane@example.com', 'smtp:j.roe@example.com'],
  memberOf: [SALES],
  userAccountControl: 514,
});
const draft = (domains = ['example.com']) => renderHook(({ user }) => useUserDraft(user, domains), { initialProps: { user: jane } });

describe('changes of a user', () => {
  it('sends only the edited field, in a form that the server accepts', () => {
    const { result } = draft();
    act(() => result.current.setText('displayName', ' Jane Q. Roe '));
    expect(result.current.changes).toEqual({ displayName: 'Jane Q. Roe' });
    expect(updateUserBodySchema.safeParse(result.current.changes).success).toBe(true);
    expect(result.current.count).toBe(1);
  });

  it('clears a field with an empty text, and counts nothing when the old value is back', () => {
    const { result } = draft();
    act(() => result.current.setText('givenName', ''));
    expect(result.current.changes).toEqual({ givenName: '' });
    act(() => result.current.setText('givenName', 'Jane '));
    expect(result.current.count).toBe(0);
  });

  it('keeps the changes while the account is read again, and drops them for the next account', () => {
    const { result, rerender } = draft();
    act(() => result.current.setText('title', 'Clerk'));
    rerender({ user: { ...jane, department: 'New' } });
    expect(result.current.changes).toEqual({ title: 'Clerk' });
    rerender({ user: { ...jane, samAccountName: 'john' } });
    expect(result.current.count).toBe(0);
  });

  it('sends groups as differences, and takes a removal back when the group is picked again', () => {
    const { result } = draft();
    act(() => result.current.addGroup({ dn: IT, name: 'IT' }));
    act(() => result.current.removeGroup(SALES));
    expect(result.current.changes).toEqual({ addGroups: [IT], removeGroups: [SALES] });
    expect(result.current.count).toBe(2);
    act(() => result.current.addGroup({ dn: SALES.toLowerCase(), name: 'Sales' }));
    act(() => result.current.removeGroup(IT));
    expect(result.current.changes).toEqual({});
  });

  it('saves an alias that was typed but not added', () => {
    const { result } = draft();
    act(() => result.current.change(() => ({ newAlias: 'new@example.com' })));
    expect(result.current.changes.proxyAddresses).toEqual([...jane.proxyAddresses, 'smtp:new@example.com']);
    act(() => result.current.change(() => ({ newAlias: 'new@' })));
    expect(result.current.errors.newAlias).toMatch(/full address/i);
  });

  it('sends the end of the last day, and an empty text for never', () => {
    const { result } = draft();
    act(() => result.current.change(() => ({ lastDay: '2027-01-31' })));
    expect(new Date(result.current.changes.accountExpiresAt!).getTime()).toBe(new Date(2027, 1, 1).getTime());
    act(() => result.current.change(() => ({ lastDay: '' })));
    expect(result.current.count).toBe(0);
  });

  it('never leaves the user principal name half written', () => {
    const { result } = draft();
    act(() => result.current.setText('userPrincipalName', '@example.com'));
    expect(result.current.errors.userPrincipalName).toBeTruthy();
    act(() => result.current.setText('userPrincipalName', 'jane@other.test'));
    expect(result.current.errors.userPrincipalName).toMatch(/no @other\.test/);
    act(() => result.current.setText('userPrincipalName', ''));
    expect(result.current.errors.userPrincipalName).toBeUndefined();
  });

  it('accepts the domain that the account has, also when the server does not list it', () => {
    const { result } = draft(['corp.example.com']);
    act(() => result.current.setText('userPrincipalName', 'j.roe@example.com'));
    expect(result.current.errors.userPrincipalName).toBeUndefined();
  });
});

describe('aliases', () => {
  const both = jane.proxyAddresses;

  it('moves the primary mark and the mail address together', () => {
    expect(makePrimary(both, both[1])).toEqual({ addresses: ['smtp:jane@example.com', 'SMTP:j.roe@example.com'], mail: 'j.roe@example.com' });
    expect(removeAlias(both, both[0])).toEqual({ addresses: ['SMTP:j.roe@example.com'], mail: 'j.roe@example.com' });
    expect(removeAlias([both[0]], both[0])).toEqual({ addresses: [], mail: '' });
    expect(addAlias([], 'a@example.com')).toEqual({ addresses: ['SMTP:a@example.com'], mail: 'a@example.com' });
  });

  it('refuses an address that is there already', () => {
    expect(aliasError(both, 'JANE@example.com')).toMatch(/already/);
  });
});
