import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import UserEditModal from '@/app/dashboard/users/UserEditModal';
import { updateUserBodySchema } from '@/lib/utils/input-validator';
import { toUserRow } from '@/app/dashboard/users/user-row';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

beforeEach(() => {
  global.fetch = vi.fn().mockImplementation((url: string) => {
    if (String(url).includes('/api/domains/suffixes')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(['example.com']) } as Response);
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) } as Response);
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * On the deep-link path (`/dashboard/users?id=…`) the row is fetched straight
 * from the directory, so the object handed to this modal is the FULL raw AD
 * entry — dn, cn, objectClass, objectGUID, objectSid, lastLogonTimestamp,
 * whenChanged and friends — not just the fields the form owns.
 *
 * The server's updateUserBodySchema is `.strict()`, so forwarding any of those
 * fails the whole save with `Unrecognized keys: "dn", "cn", …` and the admin
 * cannot save a user opened from a link at all.
 */
const RAW_LDAP_NOISE = {
  dn: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
  cn: 'Jane Roe',
  objectClass: ['top', 'person', 'organizationalPerson', 'user'],
  objectGUID: '{a1b2c3d4-0000-0000-0000-000000000000}',
  objectSid: 'S-1-5-21-1111111111-2222222222-3333333333-4444',
  lastLogonTimestamp: '133600000000000000',
  whenChanged: '20260810120000.0Z',
  distinguishedName: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
};

function rawDirectoryUser() {
  return {
    id: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
    samAccountName: 'jane',
    userPrincipalName: 'jane@example.com',
    displayName: 'Jane Roe',
    givenName: 'Jane',
    sn: 'Roe',
    mail: 'jane@example.com',
    proxyAddresses: ['SMTP:jane@example.com'],
    department: '',
    title: '',
    company: '',
    manager: '',
    telephoneNumber: '',
    mobile: '',
    streetAddress: '',
    l: '',
    st: '',
    postalCode: '',
    co: '',
    memberOf: [],
    enabled: true,
    lastLogon: '',
    whenCreated: '20240523123456.0Z',
    ...RAW_LDAP_NOISE,
  } as any;
}

type SaveFn = (user: unknown, password?: string) => Promise<void>;

async function submit(onSave: ReturnType<typeof vi.fn<SaveFn>>) {
  render(<UserEditModal isOpen onClose={() => {}} user={rawDirectoryUser()} onSave={onSave} />);
  fireEvent.change(screen.getByRole('textbox', { name: /display name/i }), {
    target: { value: 'Jane Q. Roe' },
  });
  const save = await screen.findByRole('button', { name: /save|update/i });
  fireEvent.click(save);
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  return onSave.mock.calls[0][0] as Record<string, unknown>;
}

describe('save payload', () => {
  it('forwards no raw LDAP attributes from a deep-linked user', async () => {
    const onSave = vi.fn<SaveFn>().mockResolvedValue(undefined);
    const payload = await submit(onSave);

    const leaked = Object.keys(RAW_LDAP_NOISE).filter((k) => k in payload);
    expect(leaked).toEqual([]);
  });

  it('produces a payload the server schema actually accepts', async () => {
    const onSave = vi.fn<SaveFn>().mockResolvedValue(undefined);
    const payload = await submit(onSave);

    // The real contract: parse it with the same strict schema the route uses,
    // so this test fails for any key the server would reject, not just the
    // handful enumerated above.
    const result = updateUserBodySchema.safeParse(payload);
    const unrecognized = result.success
      ? []
      : result.error.issues
          .filter((i) => i.code === 'unrecognized_keys')
          .flatMap((i) => (i as unknown as { keys: string[] }).keys);

    expect(unrecognized).toEqual([]);
  });
});

describe('only changes are sent', () => {
  it('sends nothing but the edited field', async () => {
    const onSave = vi.fn<SaveFn>().mockResolvedValue(undefined);
    expect(await submit(onSave)).toEqual({ displayName: 'Jane Q. Roe' });
  });

  it('sends an empty string to clear a field', async () => {
    const onSave = vi.fn<SaveFn>().mockResolvedValue(undefined);
    render(<UserEditModal isOpen onClose={() => {}} user={rawDirectoryUser()} onSave={onSave} />);
    fireEvent.change(screen.getByRole('textbox', { name: /first name/i }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toEqual({ givenName: '' });
  });

  it('keeps a disabled account disabled when a user opened from a link is edited', async () => {
    const onSave = vi.fn<SaveFn>().mockResolvedValue(undefined);
    // The single-user API response has userAccountControl but no `enabled`.
    const user = toUserRow({
      dn: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
      samAccountName: 'jane',
      displayName: 'Jane Roe',
      userAccountControl: 514,
      lastLogon: null,
    });
    expect(user.enabled).toBe(false);

    render(<UserEditModal isOpen onClose={() => {}} user={user} onSave={onSave} />);
    fireEvent.change(screen.getByRole('textbox', { name: /display name/i }), {
      target: { value: 'Jane Q. Roe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0]).toEqual({ displayName: 'Jane Q. Roe' });
  });

  it('drops discarded edits when the same user is reopened', () => {
    const user = rawDirectoryUser();
    const props = { onClose: () => {}, user, onSave: vi.fn<SaveFn>() };
    const { rerender } = render(<UserEditModal isOpen {...props} />);
    fireEvent.change(screen.getByRole('textbox', { name: /display name/i }), {
      target: { value: 'Discarded' },
    });
    rerender(<UserEditModal isOpen={false} {...props} />);
    rerender(<UserEditModal isOpen {...props} />);
    expect(screen.getByRole('textbox', { name: /display name/i })).toHaveProperty('value', 'Jane Roe');
  });
});
