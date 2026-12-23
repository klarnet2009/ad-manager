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
vi.mock('@/lib/utils/export', async (original) => ({ ...(await original<object>()), exportToCSV: vi.fn() }));

import AuditLogPage from '@/app/dashboard/audit/page';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { exportToCSV } from '@/lib/utils/export';

const now = new Date().toISOString();
const entry = (id: string, fields: Record<string, unknown> = {}) => ({
  id, timestamp: now, action: 'user_created', objectType: 'user', objectName: `User ${id}`,
  performedBy: 'anna (Anna Admin)', severity: 'info', success: true, ...fields,
});
const LOGS = [
  entry('1'),
  entry('2', { action: 'user_deleted', success: false, severity: 'error', errorMessage: 'Access denied', objectDn: 'CN=User 2,DC=example,DC=com' }),
  entry('3', { action: 'account_locked', severity: 'critical', performedBy: 'SYSTEM' }),
  entry('ad-4', { action: 'group_modified', objectType: 'group', performedBy: 'Active Directory' }),
];
let logs: ReturnType<typeof entry>[];
let scan: string;
/** Set to answer the list with an error. */
let failure: number | null;
/** The parameters of every request for the list. */
let asked: URLSearchParams[];
let recorded: object[];

beforeAll(() => {
  installTopLayer();
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  session.role = 'admin';
  localStorage.clear();
  window.history.replaceState({}, '', '/dashboard/audit');
  logs = LOGS;
  scan = 'complete';
  failure = null;
  asked = [];
  recorded = [];
  vi.mocked(exportToCSV).mockClear();
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const { pathname, searchParams } = new URL(String(input), 'http://localhost');
    if (init?.method === 'POST') {
      recorded.push(JSON.parse(String(init.body)));
      return Response.json({ success: true });
    }
    if (pathname === '/api/audit') {
      asked.push(searchParams);
      if (failure) return Response.json({ error: 'The log is not available' }, { status: failure });
      return Response.json({ items: logs, total: logs.length, page: 1, pageSize: 100, totalPages: 1, retentionDays: 90, directoryScan: scan });
    }
    if (pathname.startsWith('/api/audit/')) {
      const id = pathname.slice('/api/audit/'.length);
      return id === '99'
        ? Response.json(entry('99', { reason: 'Old ticket' }))
        : Response.json({ error: 'Not in the log', code: 'not_found' }, { status: 404 });
    }
    return Response.json({ items: [], total: 0, page: 1, totalPages: 1 });
  });
});
afterEach(cleanup);

const show = (address = '') => {
  window.history.replaceState({}, '', `/dashboard/audit${address}`);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <AuditLogPage />
      </ToastProvider>
    </QueryClientProvider>
  );
};
const grid = () => screen.findByRole('grid', { name: 'Audit events' });
const last = () => Object.fromEntries(asked.at(-1)!);
const inspector = () => waitFor(() => within(document.querySelector<HTMLElement>('[data-inspector]')!));

describe('Audit log', () => {
  it('names people and objects, marks only the exceptions and does not invent an author', async () => {
    show();
    const table = within(await grid());
    expect(table.getByRole('row', { name: /Anna Admin created user User 1.*anna/ })).toBeTruthy();
    expect(table.getAllByText('Failed')).toHaveLength(1);
    expect(table.getAllByText('Critical')).toHaveLength(1);
    expect(table.queryByText('Info')).toBeNull();
    expect(table.getByRole('row', { name: /Group User ad-4 was changed/ }).textContent).not.toContain('Active Directory');
    expect(table.getByText(/^Today, /)).toBeTruthy();
  });

  it('asks the server with the filters and the period from the address', async () => {
    show('?severity=critical&range=all&action=user_password_reset&actor=anna&object=user&result=failed&search=x');
    await grid();
    expect(last()).toMatchObject({
      severity: 'critical', days: '3650', action: 'user_password_reset,password_reset', actor: 'anna', objectType: 'user', success: 'false', search: 'x', page: '1',
    });
    expect(screen.getByText('Severity: Critical')).toBeTruthy();
    expect(screen.getByText('Period: All 90 days')).toBeTruthy();
    expect(screen.getByText('The log keeps 90 days')).toBeTruthy();
  });

  it('ignores filter names that it does not know', async () => {
    show('?severity=toString&range=constructor&view=x');
    await grid();
    expect(last()).toEqual({ days: '7', page: '1', pageSize: '100' });
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toBeTruthy();
  });

  it('offers only periods that the log can answer, and days from and to', async () => {
    show();
    await grid();
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    const panel = within(screen.getByRole('group', { name: 'Period' }));
    expect(panel.getAllByRole('button').map((button) => button.textContent)).toEqual(['Last 24 hours', 'Last 7 days', 'Last 30 days', 'All 90 days']);

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } });
    expect(screen.getByText('The first day is after the last one.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-06' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show these days' }));
    await waitFor(() => expect(last().from).toBe(new Date('2026-12-05T00:00:00').toISOString()));
    expect(last().to).toBe(new Date('2026-12-06T23:59:59.999').toISOString());
    expect(window.location.search).toBe('?from=2026-12-05&to=2026-12-06');
  });

  it('shows the sign-ins without a scan of the directory', async () => {
    show('?action=user_deleted');
    await grid();
    fireEvent.click(screen.getByRole('radio', { name: 'Sign-ins' }));
    await waitFor(() => expect(last().source).toBe('app'));
    expect(last().action.split(',')).toEqual(expect.arrayContaining(['login', 'login_failed', 'account_locked', 'logout']));
    expect(last().action).not.toContain('user_deleted');
    expect(window.location.search).toBe('?view=sign-ins');
  });

  it('finds an action by typing and keeps it in the address', async () => {
    show();
    await grid();
    fireEvent.click(screen.getByRole('button', { name: 'Action' }));
    const field = screen.getByRole('combobox', { name: 'Find an action' });
    fireEvent.change(field, { target: { value: 'member' } });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Member added', 'Member removed']);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(last().action).toBe('group_member_removed,local_group_member_removed'));
    expect(screen.getByText('Action: Member removed')).toBeTruthy();
  });

  it('opens the event of a row, with the reason and the identifiers, and closes it', async () => {
    show();
    fireEvent.click(within(await grid()).getByRole('row', { name: /could not delete/ }));
    const panel = await inspector();
    expect(panel.getByRole('heading', { name: 'User deleted' })).toBeTruthy();
    expect(panel.getByText('Access denied')).toBeTruthy();
    // It failed, so the user is still there.
    expect(panel.getByRole('link', { name: 'Open user' }).getAttribute('href')).toBe('/dashboard/users?id=CN%3DUser%202%2CDC%3Dexample%2CDC%3Dcom');
    expect(panel.getByRole('button', { name: 'Copy object DN' })).toBeTruthy();
    expect(window.location.search).toBe('?id=2');
    fireEvent.click(panel.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(window.location.search).toBe('?id=3'));
  });

  it('reads an event of the address that is older than the list', async () => {
    show('?id=99');
    await grid();
    expect(await (await inspector()).findByText('Old ticket')).toBeTruthy();
  });

  it('says so when an event of the address cannot be shown', async () => {
    show('?id=ad-7');
    await grid();
    expect(await (await inspector()).findByText('This event is not here')).toBeTruthy();
    cleanup();
    show('?id=123');
    expect(await (await inspector()).findByText('It is older than the log keeps.')).toBeTruthy();
  });

  it('shows the whole history of an object', async () => {
    show('?severity=error');
    fireEvent.click(within(await grid()).getByRole('row', { name: /could not delete/ }));
    fireEvent.click((await inspector()).getByRole('button', { name: 'Object history' }));
    await waitFor(() => expect(last()).toMatchObject({ dn: 'CN=User 2,DC=example,DC=com', days: '3650' }));
    expect(last().severity).toBeUndefined();
  });

  it('shows one empty state that names the filters, with a way out that keeps the period', async () => {
    logs = [];
    show('?search=zzz&range=30d');
    expect(await screen.findByText('No events match these filters')).toBeTruthy();
    expect(screen.getByText('Last 30 days, Search: zzz')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(window.location.search).toBe('?range=30d');
    expect(await screen.findByText('No events in this period')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole log' }));
    expect(window.location.search).toBe('?range=all');
  });

  it('says when the directory could not be read, also when the list is empty', async () => {
    const notice = /made outside AD Manager could not be read/;
    show();
    await grid();
    expect(screen.queryByText(notice)).toBeNull();
    cleanup();
    logs = [];
    scan = 'failed';
    show();
    expect(await screen.findByText(notice)).toBeTruthy();
    expect(screen.getByText('No events in this period')).toBeTruthy();
  });

  it('exports the whole filter in the words of the screen, and says what is missing', async () => {
    scan = 'limited';
    show('?actor=anna');
    await grid();
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText(/4 events exported.*missing from the file/)).toBeTruthy();
    expect(asked.at(-1)!.get('pageSize')).toBe('1000');
    expect(asked.at(-1)!.get('actor')).toBe('anna');
    expect(recorded).toEqual([{ list: 'audit', count: 4, filter: 'Last 7 days, Actor: anna' }]);
    const { columns, data } = vi.mocked(exportToCSV).mock.calls[0][0];
    const cell = (header: string) => {
      const column = columns.find((one) => one.header === header)!;
      return column.transform!(data[1][column.key], data[1]);
    };
    expect(cell('Action')).toBe('User deleted');
    expect(cell('Event')).toBe('anna (Anna Admin) could not delete user User 2');
  });

  it('tells a missing permission apart from a failure', async () => {
    session.role = 'read_only';
    show();
    expect(screen.getByText('You do not have permission to read the audit log')).toBeTruthy();
    expect(asked).toHaveLength(0);
    cleanup();
    session.role = 'admin';
    failure = 503;
    show();
    expect(await screen.findByText('The audit log could not be loaded')).toBeTruthy();
    failure = null;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await grid()).toBeTruthy();
  });
});
