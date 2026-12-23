import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup, within } from '@testing-library/react';
import React from 'react';
import UserEditModal from '@/app/dashboard/users/UserEditModal';

beforeAll(() => {
  // jsdom has no <dialog> implementation.
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

const SUFFIXES = ['example.com', 'corp.example.com'];
const MANAGERS = [
  { dn: 'CN=Bob Boss,OU=Staff,DC=example,DC=com', displayName: 'Bob Boss' },
  { dn: 'CN=Cara Chief,OU=Staff,DC=example,DC=com', displayName: 'Cara Chief' },
];

function baseUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
    samAccountName: 'jane',
    userPrincipalName: 'jane@example.com',
    displayName: 'Jane Roe',
    givenName: 'Jane',
    sn: 'Roe',
    mail: 'jane@example.com',
    proxyAddresses: ['SMTP:jane@example.com', 'smtp:j.roe@example.com'],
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
    pwdLastSet: '2026-07-01T08:43:21.000Z',
    accountExpires: '',
    userAccountControl: 512,
    passwordNeverExpires: true,
    ...overrides,
  } as any;
}

beforeEach(() => {
  global.fetch = vi.fn().mockImplementation((url: string) => {
    if (String(url).includes('/api/domains/suffixes')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(SUFFIXES) } as Response);
    }
    if (String(url).includes('/api/domains/password-policy')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ maxAgeDays: 42, minAgeDays: 1, minLength: 8, historyLength: 24 }),
      } as Response);
    }
    if (String(url).includes('/api/groups')) {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            items: [
              {
                dn: 'CN=IT Staff,OU=Groups,DC=example,DC=com',
                cn: 'IT Staff',
                name: 'IT Staff',
              },
            ],
          }),
      } as Response);
    }
    if (String(url).includes('/api/users')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: MANAGERS }) } as Response);
    }
    return Promise.reject(new Error(`unexpected fetch: ${url}`));
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function openModal(props: Record<string, unknown> = {}) {
  return render(
    <UserEditModal
      isOpen
      onClose={() => {}}
      user={baseUser()}
      onSave={() => {}}
      {...(props as any)}
    />
  );
}

/** Clicks a section tab by its visible label (both tablists carry the label). */
function goToTab(label: RegExp) {
  const tab = screen.getAllByRole('tab', { hidden: true }).find((t) => label.test(t.textContent || ''));
  if (!tab) throw new Error(`no tab matching ${label}`);
  fireEvent.click(tab);
}

function openOrganization() {
  const summary = screen.getByText('Organization');
  const details = summary.closest('details');
  if (details && !details.open) {
    fireEvent.click(summary);
  }
}

/**
 * A placeholder is not an accessible name — it disappears on the first
 * keystroke and screen readers and voice control cannot address the control by
 * it. Every control the admin can reach owes a real name.
 */
describe('accessible names', () => {
  it('names both halves of the composite user principal name field', () => {
    openModal();

    expect(screen.getByRole('textbox', { name: /user principal name prefix/i })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /user principal name domain/i })).toBeTruthy();
  });

  it('names the proxy address field', () => {
    openModal();
    goToTab(/general/i);

    expect(screen.getByRole('textbox', { name: /proxy address|email alias/i })).toBeTruthy();
  });

  it('names the button that clears the selected manager', () => {
    openModal({ user: baseUser({ manager: 'CN=Bob Boss,OU=Staff,DC=example,DC=com' }) });
    goToTab(/general/i);
    openOrganization();

    expect(screen.getByRole('button', { name: /clear manager/i })).toBeTruthy();
  });

  it('leaves no control on the primary tabs without an accessible name', () => {
    openModal();
    const panel = document.querySelector('[role="tabpanel"]') as HTMLElement;

    const nameless = Array.from(panel.querySelectorAll('input, select, textarea, button')).filter((el) => {
      if (el.getAttribute('aria-label') || el.getAttribute('title')) return false;
      if ((el.textContent || '').trim()) return false;
      const id = (el as HTMLElement).id;
      return !(id && document.querySelector(`label[for="${id}"]`));
    });

    expect(nameless.map((el) => el.outerHTML.slice(0, 90))).toEqual([]);
  });
});

/**
 * The manager picker is a text field that reveals a list of directory matches.
 * Without combobox semantics the list appears silently: assistive tech gets no
 * signal it exists, and there is no way to traverse or dismiss it.
 */
describe('manager combobox', () => {
  async function openSuggestions() {
    openModal();
    goToTab(/general/i);
    openOrganization();
    const input = screen.getByRole('combobox', { name: /manager/i });

    fireEvent.change(input, { target: { value: 'bo' } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350)); // debounce
    });
    return input;
  }

  it('exposes combobox semantics before anything is typed', () => {
    openModal();
    goToTab(/general/i);
    openOrganization();

    const input = screen.getByRole('combobox', { name: /manager/i });
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.getAttribute('aria-autocomplete')).toBe('list');
  });

  it('exposes the suggestions as a listbox once results arrive', async () => {
    const input = await openSuggestions();

    await waitFor(() => expect(input.getAttribute('aria-expanded')).toBe('true'));
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').length).toBe(MANAGERS.length);
  });

  it('moves the active option with the arrow keys', async () => {
    const input = await openSuggestions();
    await waitFor(() => expect(input.getAttribute('aria-expanded')).toBe('true'));
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').length).toBe(MANAGERS.length);

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const first = input.getAttribute('aria-activedescendant');
    expect(first).toBeTruthy();
    expect(document.getElementById(first!)?.getAttribute('role')).toBe('option');

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).not.toBe(first);
  });

  it('collapses on Escape without selecting anything', async () => {
    const input = await openSuggestions();
    await waitFor(() => expect(input.getAttribute('aria-expanded')).toBe('true'));

    fireEvent.keyDown(input, { key: 'Escape' });

    await waitFor(() => expect(input.getAttribute('aria-expanded')).toBe('false'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

/**
 * Closing the dialog on a fixed timer after a save would pull it out from under
 * a screen reader mid-announcement and race focus restoration against the
 * toast.
 */
describe('tab IA', () => {
  it('exposes General, Member of, and Account', () => {
    openModal();
    const labels = screen.getAllByRole('tab').map((t) => t.textContent || '');
    expect(labels.some((t) => /^General/.test(t))).toBe(true);
    expect(labels.some((t) => /Member of/.test(t))).toBe(true);
    expect(labels.some((t) => /Account/.test(t))).toBe(true);
    expect(labels.some((t) => /Identity & Directory/.test(t))).toBe(false);
  });

  it('puts Reset password on Account for existing users', () => {
    const onResetPassword = vi.fn();
    openModal({ onResetPassword });
    goToTab(/^Account/);
    expect(screen.getByRole('button', { name: /reset password/i })).toBeTruthy();
    expect(screen.queryByPlaceholderText(/enter initial password/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /reset password/i }));
    expect(onResetPassword).toHaveBeenCalledTimes(1);
  });

  it('puts initial password on General for create', () => {
    openModal({ isNew: true, user: null });
    expect(screen.getByPlaceholderText(/enter initial password/i)).toBeTruthy();
    goToTab(/^Account/);
    expect(screen.queryByRole('button', { name: /reset password/i })).toBeNull();
  });

  it('honors initialTab', () => {
    openModal({ initialTab: 'memberOf' });
    const selected = screen.getByRole('tab', { selected: true });
    expect(selected.textContent).toMatch(/Member of/);
  });
});

describe('account flags', () => {
  it('names each switch once and keeps toggles in one group', () => {
    openModal({ initialTab: 'account' });

    const names = [
      /account enabled/i,
      /must change password at next logon/i,
      /password never expires/i,
    ];

    for (const name of names) {
      expect(screen.getAllByText(name)).toHaveLength(1);
      expect(screen.getByRole('switch', { name })).toBeTruthy();
    }

    expect(screen.getAllByRole('switch')).toHaveLength(3);
    expect(screen.queryByText('UserAccountControl')).toBeNull();
  });

  it('toggles account enabled through the native change event', () => {
    openModal({ initialTab: 'account' });
    const toggle = screen.getByRole('switch', { name: /account enabled/i });
    expect(toggle).toHaveProperty('checked', true);
    fireEvent.click(toggle);
    expect(toggle).toHaveProperty('checked', false);
  });

  it('renders When created from AD Generalized Time', () => {
    openModal({ initialTab: 'account' });
    expect(screen.getByText('When created')).toBeTruthy();
    expect(screen.queryByText('Unknown')).toBeNull();
  });

  it('shows net user status facts on Account', () => {
    openModal({ initialTab: 'account' });
    expect(screen.getByText('Account active')).toBeTruthy();
    expect(screen.getByText('Account expires')).toBeTruthy();
    expect(screen.getByText('Password last set')).toBeTruthy();
    expect(screen.getByText('Password expires')).toBeTruthy();
    expect(screen.getByText('Password changeable')).toBeTruthy();
    expect(screen.getByText('Password required')).toBeTruthy();
  });

  it('clears never-expires when must-change is turned on', () => {
    openModal({
      initialTab: 'account',
      user: baseUser({ passwordNeverExpires: true, mustChangePassword: false }),
    });

    const neverExpires = screen.getByRole('switch', { name: /password never expires/i });
    const mustChange = screen.getByRole('switch', { name: /must change password at next logon/i });

    expect(neverExpires).toHaveProperty('checked', true);
    fireEvent.click(mustChange);
    expect(mustChange).toHaveProperty('checked', true);
    expect(neverExpires).toHaveProperty('checked', false);
  });
});

describe('staged membership', () => {
  it('cancel-add removes a group from the staged-add list', async () => {
    openModal({ initialTab: 'memberOf' });

    const search = screen.getByLabelText(/search groups to add/i);
    fireEvent.change(search, { target: { value: 'IT' } });

    const add = await screen.findByRole('button', { name: /^add$/i }, { timeout: 2000 });
    fireEvent.click(add);

    expect(screen.getByText('Staged to add on save')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /cancel adding it staff/i }));

    expect(screen.queryByText('Staged to add on save')).toBeNull();
    expect(screen.getByRole('button', { name: /^add$/i })).toBeTruthy();
  });
});

describe('save completion', () => {
  it('closes as soon as the save resolves, not on a timer', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn().mockResolvedValue(undefined);
    openModal({ onClose, onSave });

    fireEvent.change(screen.getByRole('textbox', { name: /display name/i }), {
      target: { value: 'Jane R. Roe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());

    // Let the microtask queue drain, but advance no timers. A close that is
    // still pending here is waiting on a setTimeout, which is the defect: the
    // dialog is pulled away mid-announcement and focus restoration races the
    // toast. Asserting after a timer advance would pass either way.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onClose).toHaveBeenCalled();
  });
});

describe('nothing is lost without asking', () => {
  it('asks before Reset password drops unsaved edits', async () => {
    const onResetPassword = vi.fn();
    openModal({ onResetPassword });
    fireEvent.change(screen.getByRole('textbox', { name: /display name/i }), { target: { value: 'Jane X' } });
    fireEvent.click(screen.getByRole('button', { name: /reset password/i }));
    expect(onResetPassword).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: /discard changes/i }));
    expect(onResetPassword).toHaveBeenCalledTimes(1);
  });

  it('keeps a generated initial password on screen after the user is created', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn().mockResolvedValue(undefined);
    openModal({ isNew: true, user: null, onClose, onSave });
    fireEvent.change(screen.getByRole('textbox', { name: /display name/i }), { target: { value: 'New Person' } });
    fireEvent.change(screen.getByRole('textbox', { name: /samaccountname/i }), { target: { value: 'n.person' } });
    fireEvent.click(screen.getByRole('button', { name: /generate password/i }));
    const password = (screen.getByPlaceholderText(/enter initial password/i) as HTMLInputElement).value;
    fireEvent.click(screen.getByRole('button', { name: /create user/i }));

    expect(await screen.findByText(password)).toBeTruthy();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ samAccountName: 'n.person' }), password);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /done/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it('does not let a reader type into the fields', () => {
    openModal({ readOnly: true });
    expect(screen.getByRole('textbox', { name: /display name/i })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: /save changes/i })).toBeNull();
  });
});

describe('group search', () => {
  it('reports a failed search instead of "no match"', async () => {
    openModal({ initialTab: 'memberOf' });
    vi.mocked(global.fetch).mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as Response);
    fireEvent.change(screen.getByLabelText(/search groups to add/i), { target: { value: 'IT' } });
    expect((await screen.findByRole('alert', {}, { timeout: 2000 })).textContent).toMatch(/could not be searched/i);
    expect(screen.queryByText(/no group matches/i)).toBeNull();
  });
});
