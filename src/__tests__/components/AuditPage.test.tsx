import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import React from 'react';
import AuditLogPage from '@/app/dashboard/audit/page';

const replace = vi.fn();
const router = { replace };
let params = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/dashboard/audit',
  useSearchParams: () => params,
}));

const now = new Date().toISOString();
const entry = (id: string, fields: Record<string, unknown> = {}) => ({
  id, timestamp: now, action: 'user_created', objectType: 'user', objectName: `User ${id}`,
  performedBy: 'Anna', severity: 'info', success: true, ...fields,
});
const LOGS = [
  entry('1'),
  entry('2', { action: 'user_deleted', success: false, severity: 'error', errorMessage: 'Access denied' }),
  entry('3', { action: 'account_locked', severity: 'critical', performedBy: 'SYSTEM' }),
  entry('4', { action: 'group_modified', objectType: 'group', performedBy: 'Active Directory' }),
];

const fetchMock = vi.fn();
const answer = (status: number, body: unknown, headers = {}) =>
  fetchMock.mockResolvedValue({ ok: status < 400, status, headers: new Headers(headers), json: async () => body });
const bodyRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

describe('Audit log', () => {
  beforeEach(() => {
    params = new URLSearchParams();
    localStorage.clear();
    fetchMock.mockReset();
    replace.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    answer(200, LOGS);
    HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('marks only the exceptions and does not invent an author', async () => {
    render(<AuditLogPage />);
    const table = await screen.findByRole('table');
    expect(within(table).getAllByText('Failed')).toHaveLength(2); // one row: its table cell and its phone cell
    expect(within(table).queryByText('Info')).toBeNull();
    expect(within(table).getByText('Not recorded')).toBeTruthy();
    expect(within(table).queryByText('Active Directory')).toBeNull();
  });

  it('starts with the filter and the period from the address', async () => {
    params = new URLSearchParams('severity=critical&range=all');
    render(<AuditLogPage />);
    await screen.findByRole('table');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/audit?days=365');
    expect(bodyRows()).toHaveLength(1);
  });

  it('opens the event from the address and removes it from the address on close', async () => {
    params = new URLSearchParams('id=2');
    render(<AuditLogPage />);
    expect(await screen.findByText('Access denied')).toBeTruthy();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('heading', { name: 'Anna could not delete user User 2' })).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(replace).toHaveBeenCalledWith('/dashboard/audit', { scroll: false });
  });

  it('opens the event from the address after a longer period is chosen', async () => {
    params = new URLSearchParams('id=99');
    render(<AuditLogPage />);
    await screen.findByRole('table');
    expect(document.querySelector('dialog[open]')).toBeNull();
    answer(200, [...LOGS, entry('99', { details: 'Old event' })]);
    fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'all' } });
    expect(await screen.findByText('Old event')).toBeTruthy();
  });

  it('ignores filter names that it does not know', async () => {
    params = new URLSearchParams('severity=toString&range=constructor');
    render(<AuditLogPage />);
    await screen.findByRole('table');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/audit?days=7');
    expect(bodyRows()).toHaveLength(4);
  });

  it('shows one empty state with a way out when the filters match nothing', async () => {
    render(<AuditLogPage />);
    await screen.findByRole('table');
    fireEvent.change(screen.getByLabelText('Search audit log'), { target: { value: 'zzz' } });
    expect(await screen.findAllByText('No events match these filters')).toHaveLength(1);
    expect(screen.queryByText(/Showing 1 to/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('table')).toBeTruthy();
    expect(bodyRows()).toHaveLength(4);
  });

  it('says when the directory could not be read, also when the list is empty', async () => {
    const notice = /made outside AD Manager could not be read/;
    render(<AuditLogPage />);
    await screen.findByRole('table');
    expect(screen.queryByText(notice)).toBeNull();
    cleanup();

    answer(200, [], { 'X-Directory-Scan': 'failed' });
    render(<AuditLogPage />);
    expect(await screen.findByText(notice)).toBeTruthy();
    expect(screen.getByText('No events in this period')).toBeTruthy();
  });

  it('tells a missing permission apart from a failure', async () => {
    answer(403, { error: 'no' });
    render(<AuditLogPage />);
    expect(await screen.findByText('You do not have permission to read the audit log')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
