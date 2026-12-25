import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import GlobalSearch from '@/components/search/GlobalSearch';
import { LEAVE_EVENT } from '@/components/layout/leave';
import { QueryProvider } from '@/lib/query';
import { csrfFetch } from '@/lib/utils/csrf-client';

const mocks = vi.hoisted(() => ({ push: vi.fn(), role: 'admin' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }), usePathname: () => '/dashboard' }));
vi.mock('@/lib/hooks/use-session', () => ({ useSession: () => ({ user: { role: mocks.role } }) }));
vi.mock('@/lib/utils/csrf-client', () => ({ csrfFetch: vi.fn() }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});
beforeEach(() => {
  mocks.push.mockReset();
  mocks.role = 'admin';
  sessionStorage.clear();
});
afterEach(cleanup);

const list = (name: string, extra = {}) =>
  Array.from({ length: 8 }, (_, i) => ({
    dn: `CN=${name}${i}`,
    cn: `${name}${i}`,
    samAccountName: `${name}${i}`,
    ...extra,
  }));

function answer(users: object[] = []) {
  vi.mocked(csrfFetch).mockImplementation(async (url) => {
    const path = String(url);
    return Response.json({
      items: path.includes('/api/users') ? users : path.includes('/api/groups') ? list('group') : path.includes('/api/computers') ? list('pc') : [],
      baseDN: 'DC=example,DC=test',
    });
  });
}

function open() {
  const onClose = vi.fn();
  render(<GlobalSearch isOpen onClose={onClose} />, { wrapper: QueryProvider });
  const input = screen.getByRole('combobox');
  return { onClose, input, type: (value: string) => fireEvent.change(input, { target: { value } }) };
}

describe('global search', () => {
  it('reports a failed search instead of "no results"', async () => {
    vi.mocked(csrfFetch).mockImplementation(async () => Response.json({ error: 'down' }, { status: 500 }));
    open().type('jane');

    expect((await screen.findByRole('alert', {}, { timeout: 3000 })).textContent).toMatch(/search failed/i);
    expect(screen.queryByText(/no results/i)).toBeNull();
  });

  it('marks disabled accounts and does not cut off computers behind users and groups', async () => {
    answer(list('user', { userAccountControl: 514 }));
    open().type('an');

    expect(await screen.findByRole('option', { name: /user0.*disabled/i }, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByRole('option', { name: /pc7/ })).toBeTruthy();
  });

  it('leads to the whole list when a kind has more matches than it shows', async () => {
    vi.mocked(csrfFetch).mockImplementation(async (url) =>
      Response.json({ items: String(url).includes('/api/users') ? list('filler') : [], total: String(url).includes('/api/users') ? 250 : 0, baseDN: 'DC=x' }));
    open().type('pa & filler');
    const more = await screen.findByRole('option', { name: 'Show all users that match' }, { timeout: 3000 });
    expect(screen.queryByRole('option', { name: /Show all groups/ })).toBeNull();
    expect(await screen.findByText('8 results, and there are more')).toBeTruthy();
    fireEvent.click(more);
    expect(mocks.push).toHaveBeenCalledWith('/dashboard/users?search=pa%20%26%20filler');
  });

  it('counts one result as one', async () => {
    vi.mocked(csrfFetch).mockImplementation(async (url) => Response.json({ items: String(url).includes('/api/users') ? list('user').slice(0, 1) : [], baseDN: 'DC=x' }));
    open().type('user0');
    expect(await screen.findByText('1 result', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('starts with the pages the role may open', () => {
    mocks.role = 'read_only';
    answer();
    const { input } = open();
    expect(screen.getByRole('option', { name: 'Password expiry' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Audit log' })).toBeNull();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(mocks.push).toHaveBeenCalledWith('/dashboard/users');
  });

  it('starts a password reset and an unlock from the keyboard', async () => {
    answer([{ dn: 'CN=Jane', cn: 'Jane', samAccountName: 'jane', userAccountControl: 512, lockedAt: '2026-12-23T10:00:00Z' }]);
    const { input, type } = open();
    type('jane');
    await screen.findByRole('option', { name: /jane.*locked/i }, { timeout: 3000 });
    await screen.findByRole('button', { name: /unlock/i });

    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(mocks.push).toHaveBeenLastCalledWith('/dashboard/users?id=jane&action=reset-password');
    fireEvent.keyDown(input, { key: 'Enter', altKey: true });
    expect(mocks.push).toHaveBeenLastCalledWith('/dashboard/users?id=jane&action=unlock');
  });

  it('offers no actions to a role that cannot use them', async () => {
    mocks.role = 'read_only';
    answer(list('user', { userAccountControl: 512 }));
    const { input, type } = open();
    type('user');
    await screen.findByRole('option', { name: /user0/ }, { timeout: 3000 });
    expect(screen.queryByRole('button', { name: /reset password/i })).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('waits for an editor with unsaved changes', async () => {
    answer();
    let proceed = () => {};
    const onLeave = (e: Event) => {
      e.preventDefault();
      proceed = (e as CustomEvent<{ proceed: () => void }>).detail.proceed;
    };
    window.addEventListener(LEAVE_EVENT, onLeave);
    const { input, onClose } = open();
    fireEvent.keyDown(input, { key: 'Enter' });
    window.removeEventListener(LEAVE_EVENT, onLeave);

    expect(onClose).toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
    proceed();
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/dashboard'));
  });
});
