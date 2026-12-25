import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { LEAVE_EVENT, SESSION_ENDED_EVENT } from '@/components/layout/leave';
import { csrfFetch } from '@/lib/utils/csrf-client';

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn() },
  user: { samAccountName: 'jane', displayName: 'Jane Roe', email: '', role: 'admin' },
  expiresAt: 0,
  fetchSession: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => mocks.router, usePathname: () => '/dashboard' }));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: mocks.user, loading: false, error: null, expiresAt: mocks.expiresAt, refetch: vi.fn() }),
  clearSessionCache: vi.fn(),
  fetchSession: mocks.fetchSession,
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
  mocks.fetchSession.mockReset();
  vi.mocked(csrfFetch).mockReset();
  mocks.user.role = 'admin';
  mocks.expiresAt = Date.now() + 60_000;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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

describe('what the browser keeps', () => {
  it('keeps the settings of the browser and forgets the searches and places of the person', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem('theme', 'light');
    localStorage.setItem('ad-manager-new-user-ou', 'OU=Sales,DC=example,DC=com');
    sessionStorage.setItem('recentSearches', '["jane"]');
    vi.mocked(csrfFetch).mockResolvedValue(Response.json({}));
    show();
    fireEvent.click(screen.getByText('Sign out', { selector: '#account-menu *' }));
    await waitFor(() => expect(sessionStorage.getItem('recentSearches')).toBeNull());
    expect(localStorage.getItem('ad-manager-new-user-ou')).toBeNull();
    expect(localStorage.getItem('theme')).toBe('light');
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

describe('the end of the session', () => {
  const runOut = async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    mocks.expiresAt = Date.now() + 60_000;
    show();
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
  };

  it('stays when another tab has extended the session', async () => {
    mocks.fetchSession.mockImplementation(async () => ({ user: mocks.user, expiresAt: Date.now() + 3_600_000 }));
    await runOut();
    expect(mocks.fetchSession).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(600_000); });
    expect(mocks.router.push).not.toHaveBeenCalled();
    expect(mocks.fetchSession).toHaveBeenCalledTimes(1);
  });

  it('goes to the sign-in page when the server knows no session, and not before it has answered', async () => {
    mocks.fetchSession.mockRejectedValue(new TypeError('Failed to fetch'));
    await runOut();
    expect(mocks.router.push).not.toHaveBeenCalled();
    mocks.fetchSession.mockResolvedValue({ user: null, expiresAt: null });
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
    expect(mocks.router.push).toHaveBeenCalledWith('/login?ended=1&redirect=%2Fdashboard%2Fusers%3Fid%3Djane');
  });

  it('tells the other tabs the new end', async () => {
    show();
    const warning = await screen.findByRole('button', { name: /stay signed in/i, hidden: true });
    const otherTab = new BroadcastChannel('ad-manager-session');
    otherTab.postMessage(Date.now() + 3_600_000);
    await waitFor(() => expect(warning.closest('dialog')?.open).toBeFalsy());
    const heard = new Promise((resolve) => { otherTab.onmessage = ({ data }) => resolve(data); });
    cleanup();
    const until = '2027-01-01T10:00:00.000Z';
    vi.mocked(csrfFetch).mockResolvedValue(Response.json({ expiresAt: until }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: /stay signed in/i, hidden: true }));
    expect(await heard).toBe(Date.parse(until));
    otherTab.close();
  });
});
