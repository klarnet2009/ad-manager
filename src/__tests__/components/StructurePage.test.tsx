import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { installTopLayer } from '../helpers/top-layer';

const session = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('next/navigation', () => import('../helpers/navigation'));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: session.role }, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import StructurePage from '@/app/dashboard/structure/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const BASE = 'DC=example,DC=com';
const STAFF = `OU=Staff,${BASE}`;
const SALES = `OU=Sales,${STAFF}`;
const HR = `OU=HR,${STAFF}`;
const EMPTY = `OU=Empty,${BASE}`;
const user = { id: `CN=Ann,${SALES}`, displayName: 'Ann Ash', samAccountName: 'ann', enabled: true, accountState: 'active' };

let ous: { dn: string; name: string; [key: string]: unknown }[];
let contents: Record<string, object | Response>;
let writes: (url: string, body: any) => Response | object;
let sent: { method: string; url: string; body: any }[];

beforeAll(installTopLayer);
beforeEach(() => {
  session.role = 'admin';
  localStorage.clear();
  window.history.replaceState({}, '', '/dashboard/structure');
  ous = [
    { dn: STAFF, name: 'Staff', description: 'Everybody', linkedPolicies: [{ gpoId: 'g1', gpoName: 'Baseline', enabled: true, enforced: true, order: 1 }] },
    { dn: SALES, name: 'Sales' },
    { dn: HR, name: 'HR' },
    { dn: EMPTY, name: 'Empty' },
  ];
  contents = { [SALES]: { users: [user] }, [HR]: { groups: [{ id: `CN=HR All,${HR}`, name: 'HR All', groupType: 'Security' }] } };
  writes = () => ({ success: true });
  sent = [];
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://x');
    if (init?.method && init.method !== 'GET') {
      const path = decodeURIComponent(url.pathname);
      const body = JSON.parse(String(init.body));
      sent.push({ method: init.method, url: path, body });
      const answer = writes(path, body);
      return answer instanceof Response ? answer : Response.json(answer);
    }
    if (url.pathname === '/api/ous') return Response.json({ items: ous, baseDN: BASE });
    if (url.pathname === '/api/ous/contents') {
      const answer = contents[url.searchParams.get('dn')!] ?? {};
      return answer instanceof Response ? answer : Response.json({ users: [], groups: [], computers: [], ous: [], ...answer });
    }
    if (url.pathname === '/api/ous/gpo-overview') {
      return Response.json({ data: [{ targetDN: BASE, targetName: 'example', targetType: 'domain', links: [{ gpoId: 'd', gpoName: 'Default Domain Policy', enabled: true, enforced: false, order: 1 }] }] });
    }
    return Response.json({ items: [] });
  });
});
afterEach(cleanup);

const show = async (query = '') => {
  window.history.replaceState({}, '', `/dashboard/structure${query}`);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <main id="main-content">
          <StructurePage />
        </main>
      </ToastProvider>
    </QueryClientProvider>
  );
  await screen.findByRole('tree', { name: 'Organizational units' });
};
const at = (dn: string) => `?ou=${encodeURIComponent(dn)}`;
const node = (name: string) => within(screen.getByRole('tree', { name: 'Organizational units' })).getByRole('treeitem', { name });
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const place = () => new URLSearchParams(window.location.search);
const heading = (name: string) => screen.findByRole('heading', { level: 2, name });

describe('organizational units', () => {
  it('opens on the domain with its OUs and its policies', async () => {
    await show();
    expect(await heading('example.com')).toBeTruthy();
    expect(node('example.com').getAttribute('aria-selected')).toBe('true');
    expect(tab(/child ous/i).textContent).toContain('2');
    await waitFor(() => expect(tab(/policies/i).textContent).toContain('1'));
  });

  it('shows all child OUs of a node picked in the filtered tree', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Filter OUs'), { target: { value: 'staff' } });
    expect(within(screen.getByRole('tree', { name: 'Organizational units' })).queryByRole('treeitem', { name: 'Empty' })).toBeNull();
    fireEvent.click(node('Staff'));
    await heading('Staff');
    expect(tab(/child ous/i).textContent).toContain('2');
    expect(place().get('ou')).toBe(STAFF);
  });

  it('chooses with the row, and opens or closes with the arrow only', async () => {
    await show();
    fireEvent.click(node('Staff'));
    await heading('Staff');
    expect(node('Staff').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Expand Staff' }));
    expect(node('Sales')).toBeTruthy();
    fireEvent.click(node('Staff'));
    expect(node('Staff').getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps the focus of the keys on their row when a branch opens', async () => {
    await show(at(EMPTY));
    await heading('Empty');
    node('Staff').focus();
    fireEvent.keyDown(node('Staff'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(node('Staff'));
    fireEvent.keyDown(node('Staff'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(node('HR'));
    fireEvent.keyDown(node('HR'), { key: 'Enter' });
    await heading('HR');
  });

  it('keeps the tab from OU to OU and opens the first one with content where it is empty', async () => {
    await show(`${at(SALES)}&tab=users`);
    expect(await screen.findByRole('row', { name: /Ann Ash/ })).toBeTruthy();
    fireEvent.click(node('HR'));
    expect(await screen.findByRole('row', { name: /HR All/ })).toBeTruthy();
    expect(tab(/groups/i).getAttribute('aria-selected')).toBe('true');
    expect(place().get('tab')).toBe('users');
    // Somebody who asks for an empty tab sees it.
    fireEvent.click(tab(/computers/i));
    expect(await screen.findByText('No computers directly here')).toBeTruthy();
  });

  it('never calls an OU empty before its contents are known', async () => {
    let answer = (_response: Response) => {};
    const normal = vi.mocked(csrfFetch).getMockImplementation()!;
    vi.mocked(csrfFetch).mockImplementation((input, init) =>
      String(input).includes('/contents') ? new Promise((resolve) => (answer = resolve)) : normal(input, init)
    );
    await show(at(SALES));
    await heading('Sales');
    expect(tab(/users/i).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByText('No child OUs')).toBeNull();
    answer(Response.json({ error: 'No answer', code: 'directory_unavailable' }, { status: 503 }));
    expect(await screen.findByText('No answer')).toBeTruthy();
    expect(screen.queryByText('No child OUs')).toBeNull();
  });

  it('gives the focus to the tree when a row of the child OUs opens', async () => {
    await show(at(STAFF));
    const row = await screen.findByRole('row', { name: /HR/ });
    row.focus();
    fireEvent.keyDown(row, { key: 'Enter' });
    await heading('HR');
    await waitFor(() => expect(document.activeElement).toBe(node('HR')));
  });

  it('opens a user on the users page with the list of this OU', async () => {
    await show(at(SALES));
    const link = await screen.findByRole('link', { name: 'Ann Ash' });
    const { pathname, searchParams } = new URL(link.getAttribute('href')!, 'http://x');
    expect([pathname, searchParams.get('ou'), searchParams.get('id')]).toEqual(['/dashboard/users', SALES, 'ann']);
  });

  it('names the place on a phone, and leads to the domain from there', async () => {
    await show(at(SALES));
    const location = screen.getByRole('button', { name: /^Organizational unit/ });
    expect(location.textContent).toBe('Staff / Sales');
    fireEvent.click(location);
    fireEvent.click(within((await screen.findAllByRole('tree')).find((tree) => tree.closest('[popover]'))!).getByRole('treeitem', { name: 'example.com' }));
    await waitFor(() => expect(place().get('ou')).toBeNull());
    expect(location.textContent).toBe('example.com');
  });

  it('says so when the OU of the address does not exist', async () => {
    contents[`OU=Gone,${BASE}`] = Response.json({ error: 'not there', code: 'not_found' }, { status: 404 });
    await show(at(`OU=Gone,${BASE}`));
    expect(await screen.findByText('This OU was not found')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show the domain' }));
    await heading('example.com');
  });

  it('finds the OU of an address that writes a sign of its name in another way', async () => {
    ous.push({ dn: `OU=pd.C\\#,${BASE}`, name: 'pd.C#' });
    await show(at(`OU=pd.C#,${BASE}`));
    await heading('pd.C#');
    expect(node('pd.C#').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });

  it('tells of objects that have no tab, and does not offer to delete the OU that holds them', async () => {
    contents[EMPTY] = { others: [{ dn: `CN=Print Desk,${EMPTY}`, name: 'Print Desk', objectClass: 'contact' }] };
    await show(at(EMPTY));
    expect(await screen.findByText(/holds 1 other object: Print Desk \(contact\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const remove = screen.getByRole('menuitem', { name: /delete/i });
    expect(remove.textContent).toContain('Not empty');
    expect(remove.getAttribute('aria-disabled')).toBe('true');
  });

  it('shows a failure as a failure, not as an empty OU', async () => {
    contents[SALES] = Response.json({ error: 'No answer', code: 'directory_unavailable' }, { status: 503 });
    await show(`${at(SALES)}&tab=users`);
    expect(await screen.findByText('No answer')).toBeTruthy();
    expect(screen.getByText('Users could not be loaded')).toBeTruthy();
    expect(tab(/users/i).textContent).toBe('Users');
  });
});

describe('changes of an OU', () => {
  it('are not offered to other roles', async () => {
    session.role = 'operator';
    await show(at(STAFF));
    await heading('Staff');
    expect(screen.queryByRole('button', { name: /new ou|edit|move|actions/i })).toBeNull();
  });

  it('creates an OU in the chosen one and opens it', async () => {
    const created = `OU=Support,${STAFF}`;
    writes = () => {
      ous.push({ dn: created, name: 'Support' });
      return Response.json({ dn: created, name: 'Support' }, { status: 201 });
    };
    await show(at(STAFF));
    fireEvent.click(await screen.findByRole('button', { name: 'New OU' }));
    const dialog = screen.getByRole('dialog', { name: 'New OU' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' Support ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create OU' }));
    await heading('Support');
    expect(sent).toEqual([{ method: 'POST', url: '/api/ous', body: { name: 'Support', parentDn: STAFF } }]);
    expect(place().get('ou')).toBe(created);
  });

  it('shows a taken name at its field until the name changes', async () => {
    writes = () => Response.json({ error: 'An object with this name already exists', code: 'name_taken' }, { status: 409 });
    await show(at(STAFF));
    fireEvent.click(await screen.findByRole('button', { name: 'New OU' }));
    const name = within(screen.getByRole('dialog', { name: 'New OU' })).getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Sales' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create OU' }));
    await waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getByText('An object with this name already exists')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(name));
    fireEvent.change(name, { target: { value: 'Sales 2' } });
    expect(screen.queryByText('An object with this name already exists')).toBeNull();
  });

  it('follows a renamed OU, with what is in it, and takes it back', async () => {
    const PEOPLE = `OU=People,${BASE}`;
    const change = (from: string, to: string, name: string) => {
      ous = ous.map((ou) => ({ ...ou, dn: ou.dn.replace(from, to), name: ou.name === (name === 'People' ? 'Staff' : 'People') ? name : ou.name }));
      return { success: true, newDn: to };
    };
    writes = (_url, body) => (body.newName === 'People' ? change(STAFF, PEOPLE, 'People') : change(PEOPLE, STAFF, 'Staff'));
    await show(at(STAFF));
    fireEvent.click(await screen.findByRole('button', { name: 'Expand Staff' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit Staff' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'People' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename OU' }));
    await heading('People');
    expect(place().get('ou')).toBe(PEOPLE);
    expect(node('Sales')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await heading('Staff');
    expect(sent.map(({ url }) => url)).toEqual([`/api/ous/${STAFF}/rename`, `/api/ous/${PEOPLE}/rename`]);
  });

  it('does not offer an OU as a place in itself, and moves it to the domain', async () => {
    writes = () => ({ success: true, newDn: `OU=Sales,${BASE}` });
    await show(at(SALES));
    fireEvent.click(await screen.findByRole('button', { name: 'Move' }));
    const dialog = screen.getByRole('dialog', { name: 'Move Sales' });
    expect(within(dialog).getByText(/^Now in Staff\./)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /move to/i }).textContent).toBe('Choose an OU');
    expect((within(dialog).getByRole('button', { name: 'Move OU' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: /move to/i }));
    const places = await within(dialog).findByRole('tree');
    // Nothing is chosen yet, and the domain is not either.
    expect(within(places).queryByRole('treeitem', { selected: true })).toBeNull();
    fireEvent.click(within(places).getByRole('button', { name: 'Expand Staff' }));
    expect(within(places).getByRole('treeitem', { name: 'HR' })).toBeTruthy();
    expect(within(places).queryByRole('treeitem', { name: 'Sales' })).toBeNull();
    fireEvent.click(within(places).getByRole('treeitem', { name: 'example.com' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move OU' }));
    await waitFor(() => expect(place().get('ou')).toBe(`OU=Sales,${BASE}`));
    expect(sent[0]).toMatchObject({ url: `/api/ous/${SALES}/move`, body: { newParentDn: BASE } });
  });

  it('deletes only after a question, and says why a full OU cannot be deleted', async () => {
    await show(at(STAFF));
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: /delete/i }).textContent).toContain('Not empty');
    cleanup();

    writes = () => Response.json({ error: 'Cannot delete OU: it contains objects.', code: 'refused' }, { status: 400 });
    await show(at(EMPTY));
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Empty?' });
    expect(sent).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete OU' }));
    expect(await within(dialog).findByText(/it contains objects/)).toBeTruthy();
    writes = () => {
      ous = ous.filter((ou) => ou.dn !== EMPTY);
      return { success: true };
    };
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete OU' }));
    await heading('example.com');
    expect(sent.at(-1)).toMatchObject({ method: 'DELETE', url: `/api/ous/${EMPTY}`, body: { confirm: true } });
  });
});
