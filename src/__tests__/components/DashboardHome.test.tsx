import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { auditQuerySchema } from '@/lib/utils/input-validator';
import { installTopLayer } from '../helpers/top-layer';

const session = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('next/navigation', () => import('../helpers/navigation'));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: session.role, samAccountName: 'me', displayName: 'Me' }, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import HomePage from '@/app/dashboard/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const now = Date.now();
const page = (items: unknown[], total = items.length) => ({ items, total, page: 1, totalPages: 1 });
const person = (samAccountName: string, displayName: string, more = {}) => ({
  dn: `CN=${displayName},OU=Staff,DC=example,DC=com`, samAccountName, displayName, memberOf: [], userAccountControl: 512, accountState: 'active', lockedAt: null, ...more,
});
const event = (id: number, more = {}) => ({
  id: String(id), timestamp: new Date(now - 60_000).toISOString(), action: 'user_created', objectType: 'user', objectName: 'Bob Smith',
  performedBy: 'a.admin (Anna Admin)', severity: 'info', success: true, ...more,
});
const STATS = {
  domain: 'corp.local', directoryReachable: true, totalUsers: 10, enabledUsers: 8, disabledUsers: 2, totalGroups: 4, totalComputers: 1200,
  organizationalUnits: 3, securityAlertCount: 0, securityAlerts: [], recentActivity: [],
};
const FAILED = () => Response.json({ error: 'The directory is not available.', domain: 'corp.local', directoryReachable: false }, { status: 503 });
let answers: Record<'stats' | 'locked' | 'expiring' | 'critical' | 'activity', () => Response>;
let sent: { method: string; path: string; params: URLSearchParams }[];

beforeAll(() => {
  installTopLayer();
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: vi.fn(async () => {}) } }));
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  session.role = 'admin';
  sent = [];
  const none = () => Response.json(page([]));
  answers = { stats: () => Response.json(STATS), locked: none, expiring: none, critical: none, activity: none };
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const { pathname: path, searchParams: params } = new URL(String(input), 'http://localhost');
    sent.push({ method: init?.method ?? 'GET', path, params });
    if (path === '/api/dashboard/stats') return answers.stats();
    if (path === '/api/users/expiring') return answers.expiring();
    if (path === '/api/users') return answers.locked();
    if (path === '/api/audit') return params.get('severity') === 'critical' ? answers.critical() : answers.activity();
    if (path.endsWith('/unlock')) {
      const { items } = await answers.locked().json();
      answers.locked = () => Response.json(page(items.slice(1)));
      return Response.json({ success: true, wasLocked: true });
    }
    return Response.json({ success: true });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <HomePage />
      </ToastProvider>
    </QueryClientProvider>
  );

describe('directory', () => {
  it('says that it is reachable and links every figure to its list', async () => {
    show();
    expect(await screen.findByText('corp.local is reachable')).toBeTruthy();
    const figure = (name: RegExp) => screen.getByRole('link', { name }).getAttribute('href');
    expect(figure(/Enabled users\s*8/)).toBe('/dashboard/users?status=enabled');
    expect(figure(/Disabled users\s*2/)).toBe('/dashboard/users?status=disabled');
    expect(figure(/Computers\s*1,200/)).toBe('/dashboard/computers');
    expect(await screen.findByText('Nothing needs attention')).toBeTruthy();
  });

  it('treats a failure as unknown: no figures, no good news, but still the log', async () => {
    answers.stats = answers.locked = answers.expiring = FAILED;
    answers.activity = () => Response.json(page([event(1)]));
    show();
    expect(await screen.findByText('The directory is not answering')).toBeTruthy();
    expect(screen.getByText('corp.local is not answering')).toBeTruthy();
    expect(screen.getAllByText('—')).toHaveLength(5);
    expect(await screen.findByRole('link', { name: /Anna Admin created user Bob Smith/ })).toBeTruthy();
    expect(screen.queryByText('No locked accounts.', { exact: false })).toBeNull();
    // One message for one cause.
    expect(screen.queryByText('Locked accounts could not be read.')).toBeNull();
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });

  it('checks again by itself, and takes the good news back when that stops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show();
    await screen.findByText('corp.local is reachable');
    const checks = () => sent.filter(({ path }) => path === '/api/dashboard/stats').length;
    expect(checks()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000 + 1000));
    expect(checks()).toBe(2);
    // The request hangs from now on, for example because the computer has no network.
    vi.mocked(csrfFetch).mockImplementation(() => new Promise(() => {}));
    await act(() => vi.advanceTimersByTimeAsync(8 * 60_000));
    expect(screen.queryByText('corp.local is reachable')).toBeNull();
    expect(screen.getByText(/^Last checked at/)).toBeTruthy();
  });
});

describe('what needs attention', () => {
  it('lists locked accounts and the passwords that expire next, each with its action', async () => {
    answers.locked = () => Response.json(page([person('j.doe', 'Jane Doe', { accountState: 'locked', lockedAt: new Date(now - 14 * 60_000).toISOString() })]));
    answers.expiring = () => Response.json(page(Array.from({ length: 6 }, (_, i) => person(`p${i}`, `Person ${i}`, { passwordExpiresAt: new Date(now + (i + 1) * 86_400_000 + 60_000).toISOString() }))));
    answers.critical = () => Response.json(page([event(7, { severity: 'critical', action: 'group_member_added', group: { dn: 'x', name: 'Domain Admins' }, member: { dn: 'y', name: 'Bob' } })]));
    show();

    expect((await screen.findByRole('link', { name: /Jane Doe.*Locked 14 min ago/ })).getAttribute('href')).toBe('/dashboard/users?id=j.doe');
    expect(screen.getByRole('link', { name: /Anna Admin added Bob to Domain Admins/ }).getAttribute('href')).toBe('/dashboard/audit?severity=critical&id=7');
    expect(screen.getAllByRole('button', { name: /^Reset password: Person/ })).toHaveLength(5);
    expect(screen.getByRole('link', { name: /Person 0.*in 1 day/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Show all: Passwords that expire next' }).getAttribute('href')).toBe('/dashboard/passwords?days=7');
    // Passwords that expired long ago are not "next".
    expect(sent.find(({ path }) => path === '/api/users/expiring')!.params.get('expired')).toBe('false');
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });

  it('unlocks at once and moves the focus to the next account', async () => {
    answers.locked = () => Response.json(page([person('a', 'Ann One', { accountState: 'locked' }), person('b', 'Ben Two', { accountState: 'locked' })]));
    show();
    const unlock = await screen.findByRole('button', { name: 'Unlock: Ann One' });
    unlock.focus();
    fireEvent.click(unlock);
    expect(await screen.findByText('Ann One unlocked')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Unlock: Ann One' })).toBeNull());
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Unlock: Ben Two'));
  });

  it('moves the focus to the next account after a reset, although the row went away behind the dialog', async () => {
    const at = (days: number) => ({ passwordExpiresAt: new Date(now + days * 86_400_000).toISOString() });
    let people = [person('a', 'Ann One', at(1)), person('b', 'Ben Two', at(2))];
    answers.expiring = () => Response.json(page(people));
    show();
    const reset = await screen.findByRole('button', { name: 'Reset password: Ann One' });
    reset.focus();
    fireEvent.click(reset);
    people = people.slice(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Reset and copy' }));
    const done = await screen.findByRole('button', { name: 'Done' });
    await waitFor(() => expect(reset.isConnected).toBe(false));
    fireEvent.click(done);
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Reset password: Ben Two'));
  });

  it('does not report good news when a check failed', async () => {
    answers.expiring = () => Response.json({ error: 'x' }, { status: 500 });
    show();
    expect(await screen.findByText('Password expiry could not be checked.')).toBeTruthy();
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });
});

describe('recent activity', () => {
  it('tells it in sentences and folds repeats', async () => {
    answers.activity = () =>
      Response.json(page([
        event(5, { action: 'user_deleted', success: false }),
        event(4),
        event(3, { action: 'login_failed', objectName: 'bob', performedBy: 'Unknown' }),
        event(2, { action: 'login_failed', objectName: 'bob', performedBy: 'Unknown' }),
      ]));
    show();
    const failed = await screen.findByRole('link', { name: /Anna Admin could not delete user Bob Smith.*Failed/ });
    expect(failed.getAttribute('href')).toBe('/dashboard/audit?id=5');
    expect(screen.getByRole('link', { name: /Sign-in failed for bob.*2 times/ })).toBeTruthy();
    // The server accepts the list of actions that this page asks for.
    const asked = sent.find(({ path, params }) => path === '/api/audit' && params.has('action'))!;
    expect(auditQuerySchema.safeParse(Object.fromEntries(asked.params)).success).toBe(true);
  });

  it('does not fold two unknown accounts into one that repeats', async () => {
    const blocked = (id: number, fingerprint: string) =>
      event(id, { action: 'account_locked', objectType: 'system', objectName: `account outside AD (fp ${fingerprint})`, performedBy: 'Unknown' });
    answers.activity = () => Response.json(page([blocked(3, 'aa11'), blocked(2, 'aa11'), blocked(1, 'bb22')]));
    show();
    const rows = await screen.findAllByRole('link', { name: /Sign-in blocked for an unknown account after repeated failures/ });
    expect(rows.map((row) => /2 times/.test(row.textContent!))).toEqual([true, false]);
  });

  it('is not there for a role without the log, and nobody can act in that role', async () => {
    session.role = 'read_only';
    answers.locked = () => Response.json(page([person('j.doe', 'Jane Doe', { accountState: 'locked' })]));
    show();
    const row = (await screen.findByRole('link', { name: /Jane Doe/ })).closest('li')!;
    expect(within(row).queryByRole('button')).toBeNull();
    expect(screen.queryByText('Recent activity')).toBeNull();
    expect(sent.some(({ path }) => path === '/api/audit')).toBe(false);
  });
});
