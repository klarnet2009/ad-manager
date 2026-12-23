import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { LEAVE_EVENT, SESSION_ENDED_EVENT } from '@/components/layout/leave';
import { csrfFetch } from '@/lib/utils/csrf-client';

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn() },
  user: { samAccountName: 'jane', displayName: 'Jane Roe', email: '', role: 'admin' },
  expiresAt: 0,
}));

vi.mock('next/navigation', () => ({ useRouter: () => mocks.router, usePathname: () => '/dashboard' }));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: mocks.user, loading: false, error: null, expiresAt: mocks.expiresAt, refetch: vi.fn() }),
  clearSessionCache: vi.fn(),
}));
vi.mock('@/lib/utils/csrf-client', () => ({ csrfFetch: vi.fn(), resetCsrfToken: vi.fn() }));
vi.mock('@/components/search/GlobalSearch', () => ({ default: () => null }));

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});
beforeEach(() => {
  window.history.replaceState(null, '', '/dashboard/users?id=jane');
  mocks.router.push.mockReset();
  vi.mocked(csrfFetch).mockReset();
  mocks.user.role = 'admin';
  mocks.expiresAt = Date.now() + 60_000;
});
afterEach(cleanup);

const show = () =>
  render(
    <ToastProvider>
      <DashboardLayout>content</DashboardLayout>
    </ToastProvider>
  );

async function extend(status: number) {
  vi.mocked(csrfFetch).mockResolvedValue(Response.json({ error: 'x' }, { status }));
  show();
  fireEvent.click(await screen.findByRole('button', { name: /stay signed in/i, hidden: true }));
}

describe('navigation', () => {
  it.each([['admin', true], ['operator', true], ['read_only', false]])('for %s has the audit log: %s', (role, shown) => {
    mocks.user.role = role;
    show();
    expect(screen.queryByRole('link', { name: 'Audit log' }) !== null).toBe(shown);
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
    // Passkeys belong to the person, so they are behind the account button.
    expect(screen.queryByRole('link', { name: 'Passkeys' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Security' })).toBeNull();
  });

  it('keeps an empty place for the inspector beside the page', () => {
    show();
    const slot = document.getElementById('inspector-slot');
    expect(slot?.childElementCount).toBe(0);
    expect(document.getElementById('main-content')?.contains(slot)).toBe(false);
  });
});

describe('leaving with unsaved changes', () => {
  it('asks before a link of the shell and before signing out', async () => {
    const kept: (() => void)[] = [];
    const onLeave = (e: Event) => {
      e.preventDefault();
      kept.push((e as CustomEvent<{ proceed: () => void }>).detail.proceed);
    };
    window.addEventListener(LEAVE_EVENT, onLeave);
    vi.mocked(csrfFetch).mockResolvedValue(Response.json({}));
    show();
    // The sidebar and the phone bar both have it; CSS shows one.
    const followed = fireEvent.click(screen.getAllByRole('link', { name: 'Users' })[0]);
    fireEvent.click(screen.getByText('Sign out', { selector: '#account-menu *' }));
    window.removeEventListener(LEAVE_EVENT, onLeave);

    expect(followed).toBe(false);
    expect(csrfFetch).not.toHaveBeenCalled();
    expect(kept).toHaveLength(2);
    kept[0]();
    expect(mocks.router.push).toHaveBeenCalledWith('/dashboard/users');
  });
});

describe('signing out', () => {
  it('says that the person is still signed in when it fails', async () => {
    vi.mocked(csrfFetch).mockResolvedValue(Response.json({ error: 'x' }, { status: 500 }));
    show();
    fireEvent.click(screen.getByText('Sign out', { selector: '#account-menu *' }));
    expect(await screen.findByText('You are still signed in')).toBeTruthy();
    expect(mocks.router.push).not.toHaveBeenCalled();
  });
});

describe('extending the session', () => {
  it('keeps the person signed in when the directory cannot be asked', async () => {
    await extend(503);
    expect(await screen.findByText(/could not be extended/i)).toBeTruthy();
    expect(mocks.router.push).not.toHaveBeenCalled();
  });

  it('stays when an editor keeps its unsaved changes', async () => {
    const keep = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener(SESSION_ENDED_EVENT, keep);
    await extend(401);
    await waitFor(() => expect(keep).toHaveBeenCalled());
    expect(mocks.router.push).not.toHaveBeenCalled();
    window.removeEventListener(SESSION_ENDED_EVENT, keep);
  });

  it('goes to the login page when the session is over', async () => {
    await extend(401);
    await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith('/login?ended=1&redirect=%2Fdashboard%2Fusers%3Fid%3Djane'));
  });
});
