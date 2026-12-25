import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { addAlias, aliasError, followMail, makePrimary, removeAlias } from '@/components/users/aliases';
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

  it('names each domain once, and both ends of the time for a date', () => {
    const { result } = draft(['example.com', 'example.net']);
    act(() => result.current.setText('userPrincipalName', 'jane@other.test'));
    expect(result.current.errors.userPrincipalName).toBe('This domain has no @other.test. Use @example.com or @example.net');
    act(() => result.current.change(() => ({ lastDay: '1969-01-01' })));
    expect(result.current.errors.lastDay).toBe('Enter a date between 1970 and 2999');
  });

  it('names the field and the limit of a value that is too long', () => {
    const { result } = draft();
    act(() => {
      result.current.setText('department', 'x'.repeat(65));
      result.current.setText('description', 'x'.repeat(1024));
      result.current.setText('streetAddress', 'x'.repeat(1025));
    });
    expect(result.current.errors).toEqual({ department: 'At most 64 characters', streetAddress: 'At most 1,024 characters' });
  });

  it('makes a new mail address the primary alias too', () => {
    const { result } = draft();
    act(() => result.current.setText('mail', 'third@example.com'));
    expect(result.current.changes).toEqual({
      mail: 'third@example.com',
      proxyAddresses: ['smtp:jane@example.com', 'smtp:j.roe@example.com', 'SMTP:third@example.com'],
    });
    act(() => result.current.setText('mail', 'j.roe@example.com'));
    expect(result.current.changes.proxyAddresses).toEqual(['smtp:jane@example.com', 'SMTP:j.roe@example.com']);
    act(() => result.current.setText('mail', 'jane@example.com'));
    expect(result.current.count).toBe(0);
  });

  it('follows the mail address also after "Make primary"', () => {
    const { result } = draft();
    const { addresses, mail } = makePrimary(jane.proxyAddresses, jane.proxyAddresses[1]);
    act(() => result.current.change(() => ({ aliases: addresses, text: { mail } })));
    act(() => result.current.setText('mail', 'jane@example.com'));
    expect(result.current.changes).toEqual({});
  });

  it('gives "Never expires" back when "Must be changed" is unticked again', () => {
    const service = { ...jane, passwordNeverExpires: true };
    const { result } = renderHook(() => useUserDraft(service, []));
    act(() => result.current.setFlag('mustChangePassword', true));
    expect(result.current.changes).toEqual({ mustChangePassword: true, passwordNeverExpires: false });
    act(() => result.current.setFlag('mustChangePassword', false));
    expect(result.current.count).toBe(0);
    // Switched off by hand, it stays off.
    act(() => result.current.setFlag('passwordNeverExpires', false));
    act(() => result.current.setFlag('mustChangePassword', true));
    act(() => result.current.setFlag('mustChangePassword', false));
    expect(result.current.changes).toEqual({ passwordNeverExpires: false });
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

  it('leaves entries of another type alone', () => {
    const entries = ['sip:jane@example.com', 'X500:/o=Org/cn=jane'];
    expect(aliasError(entries, 'jane@example.com')).toBeUndefined();
    expect(addAlias(entries, 'jane@example.com')).toEqual({ addresses: [...entries, 'SMTP:jane@example.com'], mail: 'jane@example.com' });
    expect(followMail([...entries, 'SMTP:old@example.com'], 'jane@example.com')).toEqual([...entries, 'smtp:old@example.com', 'SMTP:jane@example.com']);
    expect(followMail(entries, 'jane@example.com')).toEqual(entries);
  });

  it('refuses an address that is there already', () => {
    expect(aliasError(both, 'JANE@example.com')).toMatch(/already/);
  });
});
