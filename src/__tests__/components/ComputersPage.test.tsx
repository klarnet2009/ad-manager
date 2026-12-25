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

import ComputersPage from '@/app/dashboard/computers/page';
import { COMPUTER_COLUMNS, fitColumns } from '@/app/dashboard/computers/columns';
import { computerChanges } from '@/components/computers/ComputerInspector';
import { toComputerRow } from '@/lib/types/dto';
import { csrfFetch } from '@/lib/utils/csrf-client';

const SERVICE = 'CN=Help Desk,OU=Groups,DC=example,DC=com';
const machine = (cn: string, more: object = {}) => ({
  dn: `CN=${cn},OU=Workstations,DC=example,DC=com`,
  cn,
  samAccountName: `${cn}$`,
  operatingSystem: 'Windows 11 Enterprise',
  userAccountControl: 4096,
  enabled: true,
  memberOf: [] as string[],
  ...more,
});
let computers: ReturnType<typeof machine>[];
let writes: Record<string, (body: any) => Response | object>;
let sent: { method: string; url: string; body: any }[];
/** The questions that the list asked the server. */
let asked: URLSearchParams[];

beforeAll(() => {
  installTopLayer();
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(() => {
  session.role = 'admin';
  localStorage.clear();
  window.history.replaceState({}, '', '/dashboard/computers');
  computers = [
    machine('PC01', { location: 'Room 1', managedBy: SERVICE }),
    machine('PC02', { enabled: false, userAccountControl: 4098 }),
    { ...machine('DC01', { userAccountControl: 532480, operatingSystem: 'Windows Server 2025' }), dn: 'CN=DC01,OU=Domain Controllers,DC=example,DC=com' },
    machine('NEW01', { operatingSystem: '' }),
  ];
  writes = {};
  sent = [];
  asked = [];
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ method, url: decodeURIComponent(url), body });
      const key = Object.keys(writes).find((part) => url.includes(part));
      const answer = key ? writes[key](body) : { success: true };
      return answer instanceof Response ? answer : Response.json(answer);
    }
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname === '/api/computers') {
      asked.push(searchParams);
      return Response.json({ items: computers, total: computers.length, page: 1, totalPages: 1 });
    }
    if (pathname.startsWith('/api/computers/')) {
      const id = decodeURIComponent(pathname.slice('/api/computers/'.length));
      const found = computers.find((one) => one.samAccountName === id || one.dn === id);
      return found ? Response.json(found) : Response.json({ error: 'Computer not found', code: 'not_found' }, { status: 404 });
    }
    if (pathname === '/api/ous') return Response.json({ items: [{ dn: 'OU=Archive,DC=example,DC=com', name: 'Archive' }], baseDN: 'DC=example,DC=com' });
    return Response.json({ items: [], total: 0, page: 1, totalPages: 1 });
  });
});
afterEach(cleanup);

const show = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <ComputersPage />
      </ToastProvider>
    </QueryClientProvider>
  );
  return screen.findByRole('row', { name: /PC01/ });
};
const menuOf = (name: string) => document.querySelector<HTMLElement>(`[role="menu"][aria-label="Actions for ${name}"]`);
const choose = (name: string, action: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}`, hidden: true }));
  fireEvent.click(within(menuOf(name)!).getByRole('menuitem', { name: action }));
};
const openComputer = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('row', { name }));
  const inspector = await waitFor(() => document.querySelector<HTMLElement>('[data-inspector]')!);
  await waitFor(() => expect(within(inspector).getByLabelText('Location').closest('[inert]')).toBeNull());
  return inspector;
};
const select = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));

describe('list', () => {
  it('tells the types apart, and does not guess when the computer has reported nothing', async () => {
    await show();
    expect(screen.getByRole('row', { name: /^Select PC01 Workstation/ })).toBeTruthy();
    expect(screen.getByRole('row', { name: /^Select DC01 Domain controller/ })).toBeTruthy();
    expect(screen.getByRole('row', { name: /^Select NEW01 Type not known/ })).toBeTruthy();
  });

  it('sends the filters of the address to the server and names them when nothing matches', async () => {
    computers = [];
    window.history.replaceState({}, '', '/dashboard/computers?status=disabled&type=server&ou=OU%3DArchive%2CDC%3Dexample%2CDC%3Dcom');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ComputersPage />
      </QueryClientProvider>
    );
    expect(await screen.findByText('No disabled servers in Archive')).toBeTruthy();
    expect(Object.fromEntries(asked[0])).toMatchObject({ enabled: 'false', kind: 'server', ou: 'OU=Archive,DC=example,DC=com', sortBy: 'name' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(window.location.search).toBe('');
  });

  it('offers the systems that the computers report, not only the usual ones', async () => {
    computers.push(machine('OLD01', { operatingSystem: 'Windows Server 2012 R2 Standard' }), machine('WEB01', { operatingSystem: 'Debian GNU/Linux' }));
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'System' }));
    const menu = within(screen.getByRole('menu', { name: 'System' }));
    const names = menu.getAllByRole('menuitemradio').map((item) => item.textContent);
    expect(names.filter((name) => name === 'Windows 11')).toHaveLength(1);
    expect(names).toContain('Windows Server 2012 R2');
    fireEvent.click(menu.getByRole('menuitemradio', { name: 'Debian GNU/Linux' }));
    await waitFor(() => expect(asked.at(-1)!.get('operatingSystem')).toBe('Debian GNU/Linux'));
  });

  it('shows a system filter from the address that is no usual one', async () => {
    window.history.replaceState({}, '', '/dashboard/computers?os=Solaris');
    await show();
    expect(screen.getByRole('button', { name: 'System: Solaris' })).toBeTruthy();
  });

  it('gives a reader neither selection nor actions, and keeps an operator away from domain controllers', async () => {
    session.role = 'read_only';
    await show();
    expect(screen.queryByRole('checkbox', { name: 'Select PC01' })).toBeNull();
    expect(menuOf('PC01')).toBeNull();
    cleanup();

    session.role = 'operator';
    await show();
    expect(menuOf('PC01')!.textContent).not.toContain('Delete');
    expect(menuOf('DC01')!.textContent).toContain('Tier-0 computers need an administrator');
  });

  it('leaves room for the name when every column is shown', () => {
    const share = (columns: { width?: string }[]) => columns.reduce((sum, { width }) => sum + (width?.endsWith('%') ? parseFloat(width) : 0), 0);
    expect(share(COMPUTER_COLUMNS)).toBeGreaterThan(50);
    expect(share(fitColumns(COMPUTER_COLUMNS))).toBeCloseTo(50, 0);
  });
});

describe('one computer', () => {
  it('disables at once and offers Undo', async () => {
    await show();
    choose('PC01', /^Disable$/);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent.map(({ url }) => url.split('/').at(-1))).toEqual(['disable', 'enable']));
  });

  it('asks before it disables a domain controller, and never deletes one', async () => {
    await show();
    choose('DC01', /^Disable$/);
    expect(await screen.findByRole('heading', { name: 'Disable DC01?' })).toBeTruthy();
    expect(menuOf('DC01')!.textContent).toContain('Demote a domain controller instead of deleting it');
    expect(sent).toEqual([]);
  });

  it('asks before it deletes, and closes the inspector afterwards', async () => {
    await show();
    const inspector = await openComputer(/PC01/);
    expect(window.location.search).toBe('?id=PC01%24');
    // One step further away than what can be undone.
    expect(within(inspector).queryByRole('button', { name: 'Delete' })).toBeNull();
    fireEvent.click(within(inspector).getByRole('button', { name: 'More actions' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'More actions' })).getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(sent).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete computer' }));
    expect(await screen.findByText('PC01 deleted')).toBeTruthy();
    expect(sent).toEqual([{ method: 'DELETE', url: `/api/computers/${computers[0].dn}`, body: { confirm: true } }]);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('says that a computer of a link is gone', async () => {
    window.history.replaceState({}, '', '/dashboard/computers?id=GONE');
    await show();
    expect(await screen.findByText('This computer was not found')).toBeTruthy();
  });
});

describe('several computers', () => {
  const failFor = (dn: string) => ({ ids }: { ids: string[] }) => ({
    results: ids.map((computer) => (computer === dn ? { computer, success: false, error: 'Access denied' } : { computer, success: true })),
  });

  it('keeps what failed selected and says why', async () => {
    writes.bulk = failFor(computers[0].dn);
    await show();
    select('PC01');
    select('NEW01');
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText('1 of 2 computers disabled')).toBeTruthy();
    expect(screen.getByText('PC01: Access denied')).toBeTruthy();
    expect(screen.getByText('1 selected')).toBeTruthy();
  });

  it('lets go of what somebody else has deleted', async () => {
    writes.bulk = ({ ids }: { ids: string[] }) => ({
      results: ids.map((computer) => ({ computer, success: false, error: 'Computer not found', code: 'not_found' })),
    });
    await show();
    select('PC01');
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText('Nothing was disabled')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull());
  });

  it('counts only the computers that are still in the list', async () => {
    writes['/disable'] = () => {
      computers = computers.filter(({ cn }) => cn !== 'PC01');
      return { success: true };
    };
    await show();
    select('PC01');
    select('NEW01');
    choose('PC01', /^Disable$/);
    expect(await screen.findByText('1 selected')).toBeTruthy();
    select('NEW01');
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('asks when a domain controller is among them, and leaves it out of a delete', async () => {
    writes.bulk = failFor('');
    await show();
    ['PC01', 'PC02', 'DC01'].forEach(select);
    const bar = within(screen.getByRole('region', { name: 'Bulk actions' }));
    fireEvent.click(bar.getByRole('button', { name: 'Disable' }));
    const question = await screen.findByRole('dialog');
    expect(question.textContent).toContain('DC01');
    expect(sent).toEqual([]);
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(bar.getByRole('button', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete 2 computers' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ action: 'delete', confirm: true, ids: [computers[0].dn, computers[1].dn] }));
  });

  it('moves to an OU and offers to move back', async () => {
    writes.bulk = failFor('');
    await show();
    choose('PC01', /^Move to OU$/);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Move to/ }));
    fireEvent.click(await within(dialog).findByRole('treeitem', { name: /Archive/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move computer' }));
    expect(await screen.findByText('PC01 moved to Archive')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(sent.map(({ body }) => body)).toEqual([
        { action: 'move', targetOU: 'OU=Archive,DC=example,DC=com', ids: [computers[0].dn] },
        { action: 'move', targetOU: 'OU=Workstations,DC=example,DC=com', ids: ['CN=PC01,OU=Archive,DC=example,DC=com'] },
      ])
    );
  });
});

describe('inspector', () => {
  it('sends only edited fields, with an empty text to clear', () => {
    const computer = toComputerRow(computers[0]);
    expect(computerChanges(computer, { location: ' ', description: '', managedBy: SERVICE })).toEqual({ location: '' });
  });

  it('keeps the description on one line', async () => {
    await show();
    const inspector = await openComputer(/PC01/);
    const field = within(inspector).getByLabelText<HTMLTextAreaElement>('Description');
    fireEvent.change(field, { target: { value: 'one\ntwo' } });
    expect(field.value).toBe('one two');
  });

  it('keeps the caret where a line break became a space', async () => {
    await show();
    const inspector = await openComputer(/PC01/);
    const field = within(inspector).getByLabelText<HTMLTextAreaElement>('Description');
    fireEvent.change(field, { target: { value: 'abc\ndef', selectionStart: 4, selectionEnd: 4 } });
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(['abc def', 4, 4]);
  });

  it('keeps the text and shows the error when the save fails', async () => {
    writes['/api/computers/'] = () => Response.json({ error: 'Access denied' }, { status: 400 });
    await show();
    const inspector = await openComputer(/PC01/);
    fireEvent.change(within(inspector).getByLabelText('Location'), { target: { value: 'Room 2' } });
    fireEvent.click(within(inspector).getByRole('button', { name: 'Save' }));
    expect((await within(inspector).findByRole('alert')).textContent).toContain('Access denied');
    expect(sent[0].body).toEqual({ location: 'Room 2' });
    expect(within(inspector).getByLabelText(/^Location/)).toHaveProperty('value', 'Room 2');
  });

  it('lets a reader read and nothing else', async () => {
    session.role = 'read_only';
    await show();
    const inspector = await openComputer(/PC01/);
    expect(within(inspector).getByLabelText('Location')).toHaveProperty('readOnly', true);
    expect(within(inspector).queryByRole('button', { name: 'Disable' })).toBeNull();
    expect(within(inspector).getByText('Help Desk')).toBeTruthy();
  });
});
