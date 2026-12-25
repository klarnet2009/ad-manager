import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { installTopLayer } from '../helpers/top-layer';

const session = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('next/navigation', () => import('../helpers/navigation'));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: session.role, samAccountName: 'me', displayName: 'Me' }, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import PasswordExpiryPage from '@/app/dashboard/passwords/page';
import { timeLeft } from '@/app/dashboard/passwords/time-left';
import { csrfFetch } from '@/lib/utils/csrf-client';

const HOUR = 3_600_000;
const person = (samAccountName: string, displayName: string, hours: number) => ({
  dn: `CN=${displayName},OU=Staff,DC=example,DC=com`,
  samAccountName,
  displayName,
  memberOf: [],
  userAccountControl: 512,
  accountState: 'active',
  lockedAt: null,
  passwordExpiresAt: new Date(Date.now() + hours * HOUR + 60_000).toISOString(),
});
let people: ReturnType<typeof person>[];
let policy: () => Response;
let asked: URLSearchParams[];

beforeAll(() => {
  installTopLayer();
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: vi.fn(async () => {}) } }));
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(() => {
  session.role = 'admin';
  localStorage.clear();
  window.history.replaceState({}, '', '/dashboard/passwords');
  people = [person('old', 'Olga Old', -50), person('jane', 'Jane Roe', 5), person('soon', 'Sam Soon', 72), person('late', 'Lea Late', 500)];
  policy = () => Response.json({ maxAgeDays: 90, minAgeDays: 1, minLength: 8, historyLength: 24 });
  asked = [];
  vi.mocked(csrfFetch).mockImplementation(async (input) => {
    const { pathname, searchParams } = new URL(String(input), 'http://localhost');
    if (pathname === '/api/users/expiring') {
      asked.push(searchParams);
      return Response.json({ items: people, total: people.length, page: 1, totalPages: 1 });
    }
    if (pathname === '/api/domains/password-policy') return policy();
    if (pathname.endsWith('/reset-password')) {
      // The new password does not expire soon, so the account leaves the list.
      people = people.filter((user) => user.samAccountName !== 'jane');
      return Response.json({ success: true });
    }
    if (pathname === '/api/users/jane') return Response.json(person('jane', 'Jane Roe', 5));
    return Response.json({ success: true, items: [], total: 0, page: 1, totalPages: 1 });
  });
});
afterEach(cleanup);

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <PasswordExpiryPage />
      </ToastProvider>
    </QueryClientProvider>
  );

describe('time left', () => {
  const now = Date.UTC(2026, 11, 23, 12);
  const at = (hours: number) => timeLeft(new Date(now + hours * HOUR).toISOString(), now);
  it.each([
    [-49, '2 days ago', 'expired'],
    [0, 'under an hour ago', 'expired'],
    [0.5, 'under an hour', 'today'],
    [1.9, '1 h', 'today'],
    [-9.5, '9 h ago', 'expired'],
    [24, '1 day', 'soon'],
    [167, '6 days', 'soon'],
    [168, '7 days', 'later'],
  ])('%s hours from now reads "%s"', (hours, text, urgency) => {
    expect(at(hours)).toEqual({ text, urgency });
  });
  it('is not known without a date', () => expect(timeLeft(null)).toBeNull());
});

describe('list', () => {
  it('puts the urgent ones under a heading while it is sorted by time', async () => {
    show();
    await screen.findByRole('row', { name: /Jane Roe/ });
    const lines = screen.getAllByRole('row').map((row) => row.textContent);
    expect(lines.slice(1)).toEqual([
      'Expired', expect.stringMatching(/Olga Old.*Expired2 days ago/),
      'Next 24 hours', expect.stringMatching(/Jane Roe.*5 h/),
      'Next 7 days', expect.stringMatching(/Sam Soon.*3 days/),
      'Later', expect.stringMatching(/Lea Late.*20 days/),
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Name' }));
    await waitFor(() => expect(screen.queryByText('Next 24 hours')).toBeNull());
  });

  it('looks 30 days ahead, or as far as the address says', async () => {
    show();
    await screen.findByRole('row', { name: /Jane Roe/ });
    expect(asked[0].get('days')).toBe('30');
    const choose = (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: /^Passwords: / }));
      fireEvent.click(screen.getByRole('menuitemradio', { name }));
    };
    expect(screen.getByRole('button', { name: 'Passwords: Next 30 days' })).toBeTruthy();
    choose('Next 7 days');
    await waitFor(() => expect(asked.at(-1)!.get('days')).toBe('7'));
    expect(window.location.search).toBe('?days=7');
    choose('Next 30 days');
    expect(window.location.search).toBe('');
  });

  it('says that passwords do not expire only when the policy says so', async () => {
    policy = () => Response.json({ error: 'no answer' }, { status: 503 });
    show();
    await screen.findByRole('row', { name: /Jane Roe/ });
    expect(screen.queryByText('Passwords do not expire in this domain')).toBeNull();
    cleanup();

    policy = () => Response.json({ maxAgeDays: null });
    show();
    expect(await screen.findByText('Passwords do not expire in this domain')).toBeTruthy();
  });

  it('gives a reader the list without actions', async () => {
    session.role = 'read_only';
    show();
    await screen.findByRole('row', { name: /Jane Roe/ });
    expect(screen.queryByRole('button', { name: 'Reset password of Jane Roe', hidden: true })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Select Jane Roe' })).toBeNull();
  });
});

describe('one account', () => {
  it('keeps the generated password on screen until Done', async () => {
    show();
    await screen.findByRole('row', { name: /Jane Roe/ });
    fireEvent.click(screen.getByRole('button', { name: 'Reset password of Jane Roe', hidden: true }));
    const dialog = await screen.findByRole('dialog');
    const password = (within(dialog).getByLabelText('New password') as HTMLInputElement).value;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset and copy' }));

    await screen.findByText(password);
    // Also when the list has been read again without this account.
    await waitFor(() => expect(screen.queryByRole('row', { name: /Jane Roe/ })).toBeNull());
    expect(screen.getByText(password)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Copied' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText(password)).toBeNull());
  });

  it('takes the bar away with the only selected account', async () => {
    show();
    await screen.findByRole('row', { name: /Jane Roe/ });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Jane Roe' }));
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reset password of Jane Roe', hidden: true }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reset and copy' }));
    await waitFor(() => expect(screen.queryByRole('row', { name: /Jane Roe/ })).toBeNull());
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('opens beside the list, on this page', async () => {
    show();
    fireEvent.click(await screen.findByRole('row', { name: /Jane Roe/ }));
    expect(window.location.search).toBe('?id=jane');
    expect(await screen.findByRole('heading', { name: 'Jane Roe' })).toBeTruthy();
  });
});
