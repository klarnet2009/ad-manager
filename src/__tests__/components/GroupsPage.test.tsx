import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { installTopLayer } from '../helpers/top-layer';

const session = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('next/navigation', () => import('../helpers/navigation'));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: session.role, samAccountName: 'me', displayName: 'Me' }, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import GroupsPage from '@/app/dashboard/groups/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const DC = 'DC=example,DC=com';
const user = (name: string) => `CN=${name},OU=Staff,${DC}`;
const [ANN, BOB, NEW] = ['Ann', 'Bob', 'New Hire'].map(user);
const SALES = `CN=Sales,OU=Groups,${DC}`;
const FOREIGN = `CN=S-1-5-21-1-2-3-1106,CN=ForeignSecurityPrincipals,${DC}`;
const CHILD = 'CN=Kim,OU=People,DC=child,DC=example,DC=com';
// groupType flags: 0x80000000 security, 0x2 global, 0x8 universal.
const group = (cn: string, more: object = {}) => ({
  dn: `CN=${cn},OU=Groups,${DC}`,
  cn,
  samAccountName: cn,
  description: '',
  groupType: -2147483646,
  member: [] as string[],
  memberOf: [] as string[],
  ...more,
});

let groups: ReturnType<typeof group>[];
type Answer = (body: any) => Response | Promise<Response> | object;
let writes: Record<string, Answer>;
let sent: { method: string; url: string; body: any }[];
/** Every request for names. */
let resolved: string[][];
let resolve: (dns: string[]) => Response;
let listUrls: URL[];
let baseDN: string;

beforeAll(() => {
  installTopLayer();
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:'), revokeObjectURL: vi.fn() }));
  HTMLAnchorElement.prototype.click = vi.fn();
});

beforeEach(() => {
  session.role = 'admin';
  localStorage.clear();
  window.history.replaceState({}, '', '/dashboard/groups');
  groups = [
    group('Sales', { member: [ANN, BOB], description: 'Price list' }),
    group('Everyone Here', { groupType: -2147483640, member: Array(1500).fill(ANN), memberCount: 1500, memberIsPartial: true }),
    group('Domain Admins', { dn: `CN=Domain Admins,CN=Users,${DC}`, member: [ANN] }),
  ];
  writes = {};
  sent = [];
  resolved = [];
  listUrls = [];
  baseDN = DC;
  resolve = (dns) =>
    Response.json({
      items: dns.filter((dn) => dn !== user('Gone')).map((dn) => {
        const cn = dn.slice(3, dn.indexOf(','));
        const type = dn.includes('OU=Groups') ? 'group' : 'user';
        return { dn, cn, displayName: type === 'user' ? `${cn} Person` : undefined, samAccountName: dn === FOREIGN ? '' : cn.toLowerCase().replace('member ', 'logon-'), type };
      }),
    });
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (url.pathname === '/api/users/resolve') {
      resolved.push(body.dns);
      return resolve(body.dns);
    }
    if (method !== 'GET') {
      sent.push({ method, url: decodeURIComponent(url.pathname), body });
      const key = Object.keys(writes).find((part) => url.pathname.startsWith(part));
      const answer = key ? await writes[key](body) : { success: true };
      return answer instanceof Response ? answer : Response.json(answer);
    }
    if (url.pathname === '/api/groups') {
      listUrls.push(url);
      return Response.json({ items: groups, total: groups.length, page: 1, totalPages: 1 });
    }
    if (url.pathname.startsWith('/api/groups/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/groups/'.length));
      const found = groups.find((one) => one.dn === id);
      return found ? Response.json(found) : Response.json({ error: 'Group not found', code: 'not_found' }, { status: 404 });
    }
    if (url.pathname === '/api/ous') return Response.json({ items: [{ dn: `OU=Groups,${DC}`, name: 'Groups' }], baseDN });
    if (url.pathname === '/api/users') {
      const items = [{ dn: NEW, displayName: 'New Hire', samAccountName: 'new' }, { dn: BOB.toLowerCase(), displayName: 'Bob Person', samAccountName: 'bob' }];
      return Response.json({ items: items.filter((one) => one.displayName.toLowerCase().includes(url.searchParams.get('search') ?? '')), total: 1, page: 1, totalPages: 1 });
    }
    return Response.json({ items: [], total: 0, page: 1, totalPages: 1 });
  });
});
afterEach(cleanup);

const show = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <GroupsPage />
      </ToastProvider>
    </QueryClientProvider>
  );
  return screen.findByRole('row', { name: /Sales/ });
};
const inspector = () => within(document.querySelector<HTMLElement>('[data-inspector]')!);
/** Opens a group and waits until it takes changes. */
const openGroup = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('row', { name }));
  await waitFor(() => expect(document.querySelector('[data-inspector] [inert]')).toBeNull());
  await waitFor(() => expect(document.querySelector('[data-inspector] h2')).toBeTruthy());
  return inspector();
};
const pick = async (text: string, option: RegExp) => {
  fireEvent.change(inspector().getByRole('combobox', { name: 'Add members' }), { target: { value: text } });
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
const choose = (name: string, action: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}`, hidden: true }));
  fireEvent.click(within(screen.getByRole('menu', { name: `Actions for ${name}` })).getByRole('menuitem', { name: action }));
};
const select = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));

describe('list', () => {
  it('sends type and scope to the server and names them when nothing matches', async () => {
    window.history.replaceState({}, '', '/dashboard/groups?type=security&scope=domain_local&search=zzz');
    groups = [];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GroupsPage />
      </QueryClientProvider>
    );
    expect(await screen.findByText('No domain local security groups match “zzz”')).toBeTruthy();
    expect(Object.fromEntries(listUrls[0].searchParams)).toMatchObject({ groupType: 'security', groupScope: 'domain_local', search: 'zzz' });
  });

  it('does not show the first 1500 members as the exact number', async () => {
    await show();
    expect(screen.getByRole('row', { name: /Everyone Here/ }).textContent).toContain('1,500+');
  });

  it('does not say that nobody is in a group that accounts have as their primary group', async () => {
    groups.push(group('Domain Users', { hasPrimaryMembers: true }));
    await show();
    expect(within(screen.getByRole('row', { name: /Domain Users/ })).getByText('Members by primary group are not counted')).toBeTruthy();
    const panel = await openGroup(/Domain Users/);
    expect(panel.getByText(/have this group as their primary group belong to it too/)).toBeTruthy();
    expect(panel.queryByText('No members.')).toBeNull();
    expect(panel.getByRole('button', { name: 'Copy logon name' })).toBeTruthy();
  });

  it('does not say that a group has no members before it has read the group', async () => {
    groups.push(group('Interns'));
    await show();
    const normal = vi.mocked(csrfFetch).getMockImplementation()!;
    let release = () => {};
    vi.mocked(csrfFetch).mockImplementation((input, init) =>
      String(input).startsWith('/api/groups/')
        ? new Promise((resolve) => { release = () => resolve(Response.json(group('Interns', { hasPrimaryMembers: true }))); })
        : normal(input, init)
    );
    fireEvent.click(screen.getByRole('row', { name: /Interns/ }));
    await waitFor(() => expect(document.querySelector('[data-inspector] [inert]')).toBeTruthy());
    expect(inspector().queryByText('No members.')).toBeNull();
    release();
    expect(await inspector().findByText(/have this group as their primary group belong to it too/)).toBeTruthy();
    expect(inspector().queryByText('No members.')).toBeNull();
  });

  it('counts the members that AD lists also when others belong to the group as their primary group', async () => {
    groups.push(group('Interns', { member: [ANN, BOB], hasPrimaryMembers: true }));
    await show();
    expect(screen.getByRole('row', { name: /Interns/ }).textContent).toContain('2+');
  });

  it('does not deny a match while the search for it still runs', async () => {
    window.history.replaceState({}, '', '/dashboard/groups?search=zzzz');
    groups = [];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <GroupsPage />
      </QueryClientProvider>
    );
    expect(await screen.findByText('No groups match “zzzz”')).toBeTruthy();
    let release = () => {};
    vi.mocked(csrfFetch).mockImplementation(() => new Promise((resolve) => {
      release = () => resolve(Response.json({ items: [group('Many 7')], total: 1, page: 1, totalPages: 1 }));
    }));
    act(() => window.history.replaceState({}, '', '/dashboard/groups?search=many+7'));
    expect(await screen.findByText('Updating…')).toBeTruthy();
    expect(screen.queryByText(/No groups match/)).toBeNull();
    release();
    expect(await screen.findByRole('row', { name: /Many 7/ })).toBeTruthy();
  });

  it('offers "Select all" without a number while the server has not counted to the end', async () => {
    const normal = vi.mocked(csrfFetch).getMockImplementation()!;
    vi.mocked(csrfFetch).mockImplementation(async (input, init) =>
      String(input).startsWith('/api/groups?') ? Response.json({ items: groups, total: 200, page: 1, totalPages: 1, totalIsEstimate: true }) : normal(input, init)
    );
    await show();
    ['Sales', 'Everyone Here'].forEach(select);
    const bar = within(screen.getByRole('region', { name: 'Bulk actions' }));
    fireEvent.click(bar.getByRole('button', { name: 'Select all' }));
    expect(await bar.findByText('3 selected')).toBeTruthy();
  });

  it('gives a reader no actions, and an operator neither members nor delete', async () => {
    session.role = 'read_only';
    await show();
    expect(screen.queryByRole('button', { name: 'New group' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Actions for Sales', hidden: true })).toBeNull();
    const reader = await openGroup(/Sales/);
    expect(reader.queryByRole('combobox', { name: 'Add members' })).toBeNull();
    expect(reader.getByLabelText('Description')).toHaveProperty('readOnly', true);
    cleanup();

    window.history.replaceState({}, '', '/dashboard/groups');
    session.role = 'operator';
    await show();
    const menu = document.querySelector('[role="menu"][aria-label="Actions for Sales"]')!;
    expect(menu.textContent).toContain('Only administrators can change group membership');
    expect(menu.textContent).not.toContain('Delete');
    const operator = await openGroup(/Sales/);
    expect(operator.queryByRole('combobox', { name: 'Add members' })).toBeNull();
    expect(operator.getByLabelText('Description')).toHaveProperty('readOnly', false);
  });
});

describe('members', () => {
  it('writes nothing before Save, then everything in one request', async () => {
    await show();
    const panel = await openGroup(/Sales/);
    fireEvent.click(await panel.findByRole('button', { name: 'Remove Ann Person from Sales' }));
    await pick('new', /New Hire/);
    expect(panel.getByText('Will be removed')).toBeTruthy();
    expect(panel.getByText('Will be added')).toBeTruthy();
    expect(sent).toEqual([]);

    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual([{ method: 'PUT', url: `/api/groups/${SALES}`, body: { addMembers: [NEW], removeMembers: [ANN] } }]));
    expect(await screen.findByText('Sales saved')).toBeTruthy();
  });

  it('takes a removal back when the same person is added again, also with another spelling of the DN', async () => {
    await show();
    const panel = await openGroup(/Sales/);
    fireEvent.click(await panel.findByRole('button', { name: 'Remove Bob Person from Sales' }));
    await pick('bob', /Bob Person/);
    expect(panel.queryByText('Will be removed')).toBeNull();
    expect(panel.queryByText(/unsaved change/)).toBeNull();
  });

  it('says which members were not changed', async () => {
    writes['/api/groups/'] = () => ({ success: true, warnings: ['Remove member Bob: refused'] });
    await show();
    const panel = await openGroup(/Sales/);
    fireEvent.click(await panel.findByRole('button', { name: 'Remove Ann Person from Sales' }));
    fireEvent.click(panel.getByRole('button', { name: 'Remove Bob Person from Sales' }));
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    expect((await panel.findByRole('alert')).textContent).toContain('Not everything was saved. Remove member Bob: refused');
    expect(screen.queryByText('Sales saved')).toBeNull();
  });

  it('tells the group itself from its members in the search for new ones', async () => {
    await show();
    await openGroup(/Sales/);
    fireEvent.change(inspector().getByRole('combobox', { name: 'Add members' }), { target: { value: 'bob' } });
    expect((await screen.findByRole('option', { name: /Sales/ })).textContent).toContain('The same group');
    expect((await screen.findByRole('option', { name: /Bob Person/ })).textContent).toContain('In the list');
  });

  it('asks before it changes a Tier-0 group', async () => {
    await show();
    const panel = await openGroup(/Domain Admins/);
    await pick('new', /New Hire/);
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Whoever you add controls the domain');
    expect(sent).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change members' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ addMembers: [NEW] }));
  });

  it('claims nothing about members it does not know, and never asks for one of another domain', async () => {
    groups[0].member = [ANN, user('Gone'), FOREIGN, CHILD, `CN=Nested,OU=Groups,${DC}`];
    window.history.replaceState({}, '', '/dashboard/groups?type=security');
    await show();
    const panel = await openGroup(/Sales/);
    expect(await panel.findByText('Not found')).toBeTruthy();
    expect(panel.getAllByText('Another domain')).toHaveLength(2);
    expect(resolved.flat()).not.toContain(CHILD);
    // The server refuses to change it, so nobody is offered to.
    expect(panel.queryByRole('button', { name: /Remove Kim/ })).toBeNull();
    expect(panel.queryByRole('link', { name: 'Kim' })).toBeNull();
    expect(panel.queryByRole('link', { name: /S-1-5/ })).toBeNull();
    expect(panel.getByRole('link', { name: 'Ann Person' }).getAttribute('href')).toBe('/dashboard/users?id=ann');
    // A nested group opens in the same list.
    expect(panel.getByRole('link', { name: 'Nested' }).getAttribute('href')).toContain('/dashboard/groups?type=security&id=');
  });

  it('says that names are missing instead of "Not found" when the server cannot read them', async () => {
    resolve = () => Response.json({ error: 'Down' }, { status: 503 });
    await show();
    const panel = await openGroup(/Sales/);
    expect((await panel.findByRole('alert')).textContent).toContain('Not all names could be read');
    expect(panel.queryByText('Not found')).toBeNull();
    expect(panel.getByText('Ann')).toBeTruthy();
  });

  it('draws and resolves a large group in parts, and filters all of it', async () => {
    groups[0].member = Array.from({ length: 450 }, (_, i) => user(`Member ${String(i).padStart(3, '0')}`));
    await show();
    const panel = await openGroup(/Sales/);
    expect(await panel.findByText('Member 000 Person')).toBeTruthy();
    expect(resolved.filter((dns) => dns.length > 1).map((dns) => dns.length)).toEqual([200]);
    fireEvent.change(panel.getByRole('textbox', { name: 'Filter members' }), { target: { value: 'member 449' } });
    expect(await panel.findByText('Member 449 Person')).toBeTruthy();
    expect(panel.queryByText('Member 000 Person')).toBeNull();
    // By the logon name, which is not in the DN and was not read yet at the start.
    fireEvent.change(panel.getByRole('textbox', { name: 'Filter members' }), { target: { value: 'logon-449' } });
    expect(await panel.findByText('Member 449 Person')).toBeTruthy();
    fireEvent.change(panel.getByRole('textbox', { name: 'Filter members' }), { target: { value: 'nobody' } });
    expect(await panel.findByText('No name contains “nobody”.')).toBeTruthy();
    fireEvent.change(panel.getByRole('textbox', { name: 'Filter members' }), { target: { value: '' } });
    fireEvent.click(await panel.findByRole('button', { name: 'Show 200 more' }));
    expect(await panel.findByText('Member 399 Person')).toBeTruthy();
    expect(panel.getByRole('button', { name: 'Show 50 more' })).toBeTruthy();
  });

  it('leaves members outside the base of the server alone, so the others keep their names', async () => {
    baseDN = `OU=Staff,${DC}`;
    const outside = `CN=Olga,OU=Elsewhere,${DC}`;
    groups[0].member = [ANN, outside];
    // As the server does: one DN out of scope and the whole request is refused.
    const answer = resolve;
    resolve = (dns) => (dns.every((dn) => dn.endsWith(baseDN)) ? answer(dns) : Response.json({ error: 'Out of scope' }, { status: 400 }));
    await show();
    const panel = await openGroup(/Sales/);
    expect(await panel.findByText('Ann Person')).toBeTruthy();
    expect(panel.getByText('Out of scope')).toBeTruthy();
    expect(panel.queryByRole('alert')).toBeNull();
    expect(panel.queryByRole('button', { name: /Remove Olga/ })).toBeNull();
    choose('Sales', 'Export members');
    expect(await screen.findByText('2 members of Sales exported')).toBeTruthy();
  });

  it('exports every member, also the ones without a name', async () => {
    groups[0].member = [ANN, user('Gone'), CHILD];
    await show();
    choose('Sales', 'Export members');
    expect(await screen.findByText('3 members of Sales exported')).toBeTruthy();
    expect(sent).toEqual([{ method: 'POST', url: '/api/audit/exports', body: { list: 'members', count: 3, groupDn: SALES } }]);
  });
});

describe('details', () => {
  it('saves Managed by as the picked person', async () => {
    await show();
    const panel = await openGroup(/Sales/);
    fireEvent.change(panel.getByRole('combobox', { name: 'Managed by' }), { target: { value: 'new' } });
    fireEvent.click(await screen.findByRole('option', { name: /New Hire/ }));
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ managedBy: NEW }));
  });

  it('keeps the caret where a line break became a space', async () => {
    await show();
    const panel = await openGroup(/Sales/);
    const field = panel.getByLabelText<HTMLTextAreaElement>('Description');
    fireEvent.change(field, { target: { value: 'abc\ndef', selectionStart: 4, selectionEnd: 4 } });
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(['abc def', 4, 4]);
  });

  it('says that a group of a link is gone', async () => {
    window.history.replaceState({}, '', `/dashboard/groups?id=${encodeURIComponent(`CN=Old,${DC}`)}`);
    await show();
    expect(await screen.findByText('This group was not found')).toBeTruthy();
  });
});

describe('new group', () => {
  it('shows a taken name at its field', async () => {
    writes['/api/groups'] = () => Response.json({ error: 'A group with this name already exists in the domain. Choose another name', code: 'name_taken' }, { status: 409 });
    window.history.replaceState({}, '', `/dashboard/groups?ou=${encodeURIComponent(`OU=Groups,${DC}`)}`);
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'New group' }));
    const name = within(await screen.findByRole('dialog')).getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Sales' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }));
    expect(await screen.findByText('A group with this name already exists in the domain. Choose another name.')).toBeTruthy();
    expect(name.getAttribute('aria-invalid')).toBe('true');
  });

  it('marks a missing name, creates it in the chosen OU and opens it for its members', async () => {
    const made = group('Buyers');
    writes['/api/groups'] = () => {
      groups.push(made);
      return Response.json(made, { status: 201 });
    };
    window.history.replaceState({}, '', `/dashboard/groups?ou=${encodeURIComponent(`OU=Groups,${DC}`)}`);
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'New group' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Create group' }));
    expect(await dialog.findByText('Enter a name')).toBeTruthy();
    expect(sent).toEqual([]);

    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: ' Buyers ' } });
    fireEvent.click(dialog.getByRole('radio', { name: 'Universal' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Create group' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ cn: 'Buyers', samAccountName: 'Buyers', groupType: -2147483640, groupScope: 8, ou: `OU=Groups,${DC}` }));
    expect(await screen.findByText('Buyers created')).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('Add members'));
  });
});

describe('delete', () => {
  it('sends the confirmation, and the typed name for a Tier-0 group', async () => {
    await show();
    choose('Sales', 'Delete');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete group' }));
    await waitFor(() => expect(sent).toEqual([{ method: 'DELETE', url: `/api/groups/${SALES}`, body: { confirm: true } }]));
    expect(await screen.findByText('Sales deleted')).toBeTruthy();

    choose('Domain Admins', 'Delete');
    const button = await screen.findByRole('button', { name: 'Delete group' });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByPlaceholderText('Domain Admins'), { target: { value: 'Domain Admins' } });
    fireEvent.click(button);
    await waitFor(() => expect(sent[1]?.body).toEqual({ confirm: true, confirmName: 'Domain Admins' }));
  });

  it('says what the members of the selected groups lose, by the type of the groups', async () => {
    // Global distribution groups.
    groups.push(group('News', { groupType: 2 }), group('Events', { groupType: 2 }));
    await show();
    const question = async (names: string[]) => {
      names.forEach(select);
      fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete' }));
      const dialog = await screen.findByRole('dialog');
      const text = dialog.textContent;
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      names.forEach(select);
      return text;
    };
    const mail = await question(['News', 'Events']);
    expect(mail).toContain('mail to these groups does not reach them any more');
    expect(mail).not.toContain('permission');
    expect(await question(['Sales', 'Everyone Here'])).toContain('lose every permission that they have through these groups');
    const both = await question(['Sales', 'News']);
    expect(both).toContain('permission');
    expect(both).toContain('mail');
  });

  it('is off for a primary group, with the reason, from every place', async () => {
    const REASON = 'The primary group of an account cannot be deleted';
    groups.push(group('Interns', { hasPrimaryMembers: true }));
    await show();
    const item = (menu: string) => {
      fireEvent.click(screen.getByRole('button', { name: menu, hidden: true }));
      return within(screen.getByRole('menu', { name: menu })).getByRole('menuitem', { name: /^Delete/ });
    };
    expect(item('Actions for Interns').textContent).toContain(REASON);
    await openGroup(/Interns/);
    expect(item('More actions').textContent).toContain(REASON);

    select('Interns');
    const remove = () => within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete' });
    expect(remove().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(remove());
    expect(screen.queryByRole('dialog')).toBeNull();

    select('Sales');
    fireEvent.click(remove());
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain(`One group is left out. ${REASON}`);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete 1 group' }));
    await waitFor(() => expect(sent.map(({ body }) => body.ids)).toEqual([[SALES]]));
  });

  it('counts only the groups that are still in the list', async () => {
    writes['/api/groups/'] = () => {
      groups = groups.filter(({ cn }) => cn !== 'Sales');
      return { success: true };
    };
    await show();
    select('Sales');
    select('Everyone Here');
    const panel = await openGroup(/Sales/);
    fireEvent.change(panel.getByLabelText('Description'), { target: { value: 'New' } });
    fireEvent.click(panel.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('1 selected')).toBeTruthy();
    select('Everyone Here');
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('lets go of what somebody else has deleted', async () => {
    writes['/api/groups/bulk'] = ({ ids }) => ({
      results: ids.map((dn: string) => (dn === SALES ? { group: dn, success: false, error: 'Group not found', code: 'not_found' } : { group: dn, success: true })),
    });
    await show();
    ['Sales', 'Everyone Here'].forEach(select);
    fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete 2 groups' }));
    expect(await screen.findByText('1 of 2 groups deleted')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull());
  });

  it('leaves Tier-0 groups out of a selection and keeps what failed selected', async () => {
    writes['/api/groups/bulk'] = ({ ids }) => ({
      results: ids.map((dn: string) => (dn === SALES ? { group: dn, success: false, error: 'Access denied' } : { group: dn, success: true })),
    });
    await show();
    ['Sales', 'Everyone Here', 'Domain Admins'].forEach(select);
    fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('One Tier-0 group is left out');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete 2 groups' }));
    expect(await screen.findByText('1 of 2 groups deleted')).toBeTruthy();
    expect(screen.getByText('Sales: Access denied')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Select Sales' })).toHaveProperty('checked', true);
    expect(sent[0].body.ids).toHaveLength(2);
  });
});
