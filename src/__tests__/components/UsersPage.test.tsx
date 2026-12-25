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

import UsersPage from '@/app/dashboard/users/page';
import { allowAddressAction } from '@/lib/utils/address-action';
import { csrfFetch } from '@/lib/utils/csrf-client';

const PAYROLL = 'CN=Payroll,OU=Groups,DC=example,DC=com';
const person = (samAccountName: string, displayName: string, more: object = {}) => ({
  dn: `CN=${displayName},OU=Staff,DC=example,DC=com`,
  samAccountName,
  displayName,
  userPrincipalName: `${samAccountName}@example.com`,
  memberOf: [] as string[],
  userAccountControl: 512,
  accountState: 'active',
  lockedAt: null,
  ...more,
});
let people: ReturnType<typeof person>[];
type Answer = (body: any) => Response | Promise<Response> | object;
/** Answers of the writes, by a part of the address. */
let writes: Record<string, Answer>;
/** Every write that was sent. */
let sent: { method: string; url: string; body: any }[];

beforeAll(() => {
  installTopLayer();
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: vi.fn(async () => {}) } }));
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

beforeEach(() => {
  session.role = 'admin';
  localStorage.clear();
  window.history.replaceState({}, '', '/dashboard/users');
  people = [
    person('jane', 'Jane Roe', { title: 'Clerk' }),
    person('john', 'John Doe', { memberOf: [PAYROLL] }),
    person('boss', 'Bo Boss', { memberOf: ['CN=Domain Admins,CN=Users,DC=example,DC=com'] }),
    person('left', 'Lea Left', { userAccountControl: 514, accountState: 'disabled' }),
  ];
  writes = {};
  sent = [];
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ method, url: decodeURIComponent(url), body });
      const key = Object.keys(writes).find((part) => url.includes(part));
      const answer = key ? await writes[key](body) : { success: true };
      return answer instanceof Response ? answer : Response.json(answer);
    }
    const { pathname, searchParams } = new URL(url, 'http://localhost');
    if (pathname === '/api/users') {
      const search = (searchParams.get('search') ?? '').toLowerCase();
      const items = people.filter((user) => user.displayName.toLowerCase().includes(search));
      return Response.json({ items, total: items.length, page: 1, totalPages: 1 });
    }
    if (pathname.startsWith('/api/users/')) {
      const id = decodeURIComponent(pathname.slice('/api/users/'.length));
      const user = people.find((one) => one.samAccountName === id || one.dn === id);
      return user ? Response.json(user) : Response.json({ error: 'User not found', code: 'not_found' }, { status: 404 });
    }
    if (pathname === '/api/ous') return Response.json({ items: [{ dn: 'OU=Sales,DC=example,DC=com', name: 'Sales' }], baseDN: 'DC=example,DC=com' });
    if (pathname === '/api/domains/suffixes') return Response.json(['example.com']);
    if (pathname === '/api/domains/password-policy') return Response.json({ maxAgeDays: 42, minAgeDays: 1, minLength: 8, historyLength: 24 });
    return Response.json({ items: [], total: 0, page: 1, totalPages: 1 });
  });
});
afterEach(cleanup);

const show = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    </QueryClientProvider>
  );
  return screen.findByRole('row', { name: /Jane Roe/ });
};
const choose = async (name: string, action: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: `Actions for ${name}`, hidden: true }));
  const menu = screen.getByRole('menu', { name: `Actions for ${name}` });
  fireEvent.click(within(menu).getByRole('menuitem', { name: action }));
};
const openUser = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('row', { name }));
  const inspector = await waitFor(() => document.querySelector<HTMLElement>('[data-inspector]')!);
  await waitFor(() => expect(within(inspector).getByLabelText('Title')).toHaveProperty('readOnly', false));
  return inspector;
};
const select = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));

describe('list', () => {
  it('keeps the filter in the address and names it when nothing matches', async () => {
    window.history.replaceState({}, '', '/dashboard/users?status=locked&search=zzz');
    people = [];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <UsersPage />
      </QueryClientProvider>
    );
    expect(await screen.findByText('No locked users match “zzz”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(window.location.search).toBe('');
  });

  it('uses the word of the home page for its number, and offers it in the menu only while it is set', async () => {
    window.history.replaceState({}, '', '/dashboard/users?status=enabled&search=zzz');
    people = [];
    render(
      <QueryClientProvider client={new QueryClient()}>
        <UsersPage />
      </QueryClientProvider>
    );
    expect(await screen.findByText('No enabled users match “zzz”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Status: All enabled' }));
    expect(screen.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual(['Enabled', 'Locked', 'Expired', 'Disabled', 'All enabled']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter Status' }));
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(4);
  });

  it('drops the selection when the search changes, so rows out of sight are never acted on', async () => {
    await show();
    select('Jane Roe');
    expect(screen.getByText('1 selected')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search users' }), { target: { value: 'john' } });
    await waitFor(() => expect(screen.queryByText('1 selected')).toBeNull());
  });

  it('gives a reader neither selection nor actions, and an operator no delete', async () => {
    session.role = 'read_only';
    await show();
    expect(screen.queryByRole('checkbox', { name: 'Select Jane Roe' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New user' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Actions for Jane Roe', hidden: true })).toBeNull();
    cleanup();

    session.role = 'operator';
    await show();
    const menu = document.querySelector('[role="menu"][aria-label="Actions for Bo Boss"]')!;
    expect(menu.textContent).not.toContain('Delete');
    expect(menu.textContent).toContain('Tier-0 accounts need an administrator');
  });
});

describe('one account', () => {
  it('disables at once and offers Undo', async () => {
    await show();
    await choose('Jane Roe', /^Disable$/);
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent.map(({ url }) => url.split('/').at(-1))).toEqual(['disable', 'enable']));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks before it disables a Tier-0 account', async () => {
    await show();
    await choose('Bo Boss', /^Disable$/);
    expect(await screen.findByRole('heading', { name: 'Disable Bo Boss?' })).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it('says so when a change from the list fails', async () => {
    writes.disable = () => Response.json({ error: 'Insufficient access rights' }, { status: 403 });
    await show();
    await choose('Jane Roe', /^Disable$/);
    expect(await screen.findByText('Insufficient access rights')).toBeTruthy();
    expect(screen.queryByText('Jane Roe disabled')).toBeNull();
  });

  it('asks for the name when the server finds a protected account, and closes only when it is deleted', async () => {
    let finish!: (answer: Response) => void;
    writes['/api/users/'] = (body) =>
      body.confirmName === 'jane'
        ? new Promise<Response>((resolve) => { finish = resolve; })
        : Response.json({ error: 'This is a privileged object. Type its name (jane) to confirm.', code: 'name_required' }, { status: 400 });
    await show();
    await choose('Jane Roe', /^Delete$/);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete user' }));
    fireEvent.change(await within(dialog).findByPlaceholderText('jane'), { target: { value: 'jane' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete user' }));
    await waitFor(() => expect(finish).toBeTruthy());
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('heading', { name: 'Delete Jane Roe?' })).toBeTruthy();

    finish(Response.json({ success: true }));
    expect(await screen.findByText('Jane Roe deleted')).toBeTruthy();
    expect(sent.map(({ body }) => body)).toEqual([{ confirm: true }, { confirm: true, confirmName: 'jane' }]);
  });

  it('keeps the groups that could not be copied on screen until Done', async () => {
    writes['clone-groups'] = () => ({ added: [], skipped: [], failed: [{ dn: PAYROLL, error: 'denied by policy' }] });
    await show();
    await choose('Jane Roe', /^Clone groups$/);
    fireEvent.change(await screen.findByRole('combobox', { name: 'Copy from' }), { target: { value: 'john' } });
    fireEvent.click(await screen.findByRole('option', { name: /John Doe/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 group' }));
    expect(await screen.findByText('denied by policy')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText('denied by policy')).toBeNull());
  });
});

describe('several accounts', () => {
  const failFor = (dn: string) => ({ ids }: { ids: string[] }) => ({
    results: ids.map((user) => (user === dn ? { user, success: false, error: 'Access denied' } : { user, success: true })),
  });

  it('keeps what failed selected and says why', async () => {
    writes.bulk = failFor(people[0].dn);
    await show();
    select('Jane Roe');
    select('John Doe');
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText('1 of 2 users disabled')).toBeTruthy();
    expect(screen.getByText('Jane Roe: Access denied')).toBeTruthy();
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Select Jane Roe' })).toHaveProperty('checked', true);
  });

  it('drops an account that somebody else has deleted from the selection', async () => {
    const [jane, john] = people;
    writes.bulk = ({ ids }) => {
      people = people.filter((user) => user !== john);
      return { results: ids.map((user: string) => (user === john.dn ? { user, success: false, error: 'User not found', code: 'not_found' } : { user, success: user !== jane.dn, error: 'Access denied' })) };
    };
    await show();
    select('Jane Roe');
    select('John Doe');
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText(/John Doe: User not found/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('row', { name: /John Doe/ })).toBeNull());
    expect(screen.getByRole('checkbox', { name: 'Select Jane Roe' })).toHaveProperty('checked', true);
    expect(screen.getByText('1 selected')).toBeTruthy();
  });

  it('drops the only selected account when it is gone', async () => {
    const [jane] = people;
    writes.bulk = ({ ids }) => {
      people = people.filter((user) => user !== jane);
      return { results: ids.map((user: string) => ({ user, success: false, error: 'User not found', code: 'not_found' })) };
    };
    await show();
    select('Jane Roe');
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText('Nothing was disabled')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull());
  });

  it('moves the others back when one OU refuses, and names what stayed', async () => {
    people[1] = { ...people[1], dn: 'CN=John Doe,OU=Branch,DC=example,DC=com' };
    writes.bulk = ({ ids, targetOU }) => ({
      results: ids.map((user: string) => (targetOU.startsWith('OU=Staff') ? { user, success: false, error: 'Staff already contains an object called "Jane Roe"' } : { user, success: true })),
    });
    await show();
    select('Jane Roe');
    select('John Doe');
    fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Move' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Move to/ }));
    fireEvent.click(await within(dialog).findByRole('treeitem', { name: /Sales/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move users' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Not everything was undone')).toBeTruthy();
    expect(screen.getByText(/^Jane Roe: Staff already contains/)).toBeTruthy();
    expect(screen.getByText('John Doe moved back to Branch')).toBeTruthy();
    expect(sent.map(({ body }) => body.targetOU)).toEqual(['OU=Sales,DC=example,DC=com', people[0].dn.replace('CN=Jane Roe,', ''), 'OU=Branch,DC=example,DC=com']);
  });

  it('changes only the accounts that are in the other state', async () => {
    writes.bulk = failFor('');
    await show();
    select('Jane Roe');
    select('Lea Left');
    fireEvent.click(screen.getByRole('button', { name: 'Enable' }));
    await waitFor(() => expect(sent[0]?.body.ids).toEqual([people[3].dn]));
  });

  it('asks before it deletes, and leaves Tier-0 accounts out', async () => {
    writes.bulk = failFor('');
    await show();
    ['Jane Roe', 'John Doe', 'Bo Boss'].forEach(select);
    fireEvent.click(within(screen.getByRole('region', { name: 'Bulk actions' })).getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('One Tier-0 account is left out');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete 2 users' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ action: 'delete', confirm: true, ids: [people[0].dn, people[1].dn] }));
  });
});

describe('inspector', () => {
  it('saves only what changed and shows a failure above the buttons, with the text kept', async () => {
    writes['/api/users/'] = () => Response.json({ error: 'The directory refused the change' }, { status: 400 });
    await show();
    const inspector = await openUser(/Jane Roe/);
    expect(window.location.search).toBe('?id=jane');
    fireEvent.change(within(inspector).getByLabelText('Title'), { target: { value: 'Head clerk' } });
    fireEvent.click(within(inspector).getByRole('button', { name: 'Save' }));
    expect((await within(inspector).findByRole('alert')).textContent).toContain('The directory refused the change');
    expect(sent[0].body).toEqual({ title: 'Head clerk' });
    expect(within(inspector).getByLabelText(/^Title/)).toHaveProperty('value', 'Head clerk');
  });

  it('marks a mistake instead of sending it', async () => {
    await show();
    const inspector = await openUser(/Jane Roe/);
    fireEvent.change(within(inspector).getByLabelText('Email'), { target: { value: 'jane@' } });
    fireEvent.click(within(inspector).getByRole('button', { name: 'Save' }));
    expect(await within(inspector).findByText(/Enter a full address/)).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it('shows a value that the server refused at its field', async () => {
    writes['/api/users/'] = () => Response.json({ error: 'This user principal name is already in use', code: 'name_taken', field: 'userPrincipalName' }, { status: 409 });
    await show();
    const inspector = await openUser(/Jane Roe/);
    const field = within(inspector).getByLabelText(/^User principal name/);
    fireEvent.change(field, { target: { value: 'john@example.com' } });
    fireEvent.click(within(inspector).getByRole('button', { name: 'Save' }));
    expect(await within(inspector).findByText('This user principal name is already in use')).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(field, { target: { value: 'jane.r@example.com' } });
    expect(within(inspector).queryByText('This user principal name is already in use')).toBeNull();
  });

  it('offers only a mail alias as the primary address, and names the type of the others', async () => {
    people[0] = person('jane', 'Jane Roe', { mail: 'm@example.com', proxyAddresses: ['SMTP:m@example.com', 'smtp:n@example.com', 'sip:u@example.com', 'X500:/o=Org/cn=abc'] });
    await show();
    const inspector = await openUser(/Jane Roe/);
    expect(within(inspector).getAllByRole('button', { name: /the primary address$/ }).map((button) => button.getAttribute('aria-label'))).toEqual(['Make n@example.com the primary address']);
    expect(within(inspector).getByText('SIP')).toBeTruthy();
    expect(within(inspector).getByText('X500')).toBeTruthy();

    // A new mail address goes along with the primary alias, and the field says so.
    fireEvent.change(within(inspector).getByLabelText('Email'), { target: { value: 'new@example.com' } });
    expect(within(inspector).getByText('It also becomes the primary alias')).toBeTruthy();
    expect(within(inspector).getByText('new@example.com').parentElement!.textContent).toContain('Primary');
    fireEvent.change(within(inspector).getByLabelText(/^Email/), { target: { value: '' } });
    expect(within(inspector).getByText('m@example.com stays the primary alias')).toBeTruthy();
  });

  describe('an email address that is corrected before it is saved', () => {
    const [FIRST, SECOND] = ['first@example.com', 'second@example.com'];
    const open = async (proxyAddresses = [`smtp:${FIRST}`, `SMTP:${SECOND}`]) => {
      people[0] = person('jane', 'Jane Roe', { mail: SECOND, proxyAddresses });
      await show();
      const panel = within(await openUser(/Jane Roe/));
      const email = () => panel.getByLabelText<HTMLInputElement>(/^Email/);
      return {
        email,
        press: (name: string) => fireEvent.click(panel.getByRole('button', { name })),
        type: (value: string) => fireEvent.change(email(), { target: { value } }),
        add: (value: string) => {
          fireEvent.change(panel.getByLabelText('Add an alias'), { target: { value } });
          fireEvent.click(panel.getByRole('button', { name: 'Add alias' }));
        },
        isUnchanged: () => panel.queryByRole('button', { name: 'Save' }) === null,
        save: async () => {
          fireEvent.click(panel.getByRole('button', { name: 'Save' }));
          await waitFor(() => expect(sent).toHaveLength(1));
          return sent[0].body;
        },
      };
    };

    it('leaves nothing behind when an alias was removed in between', async () => {
      const { type, press, save } = await open();
      type('wrong@example.com');
      press(`Remove ${FIRST}`);
      type('right@example.com');
      expect(await save()).toEqual({ mail: 'right@example.com', proxyAddresses: [`smtp:${SECOND}`, 'SMTP:right@example.com'] });
    });

    it('leaves nothing behind when an alias was added and the old address is back', async () => {
      const { type, add, save } = await open();
      type('wrong@example.com');
      add('third@example.com');
      type(SECOND);
      expect(await save()).toEqual({ proxyAddresses: [`smtp:${FIRST}`, `SMTP:${SECOND}`, 'smtp:third@example.com'] });
    });

    it('leaves nothing behind when another alias became the primary one', async () => {
      const { type, press, save } = await open();
      type('wrong@example.com');
      press(`Make ${FIRST} the primary address`);
      expect(await save()).toEqual({ mail: FIRST, proxyAddresses: [`SMTP:${FIRST}`, `smtp:${SECOND}`] });
    });

    it('goes back to the former address when the typed one is removed from the list', async () => {
      const { type, press, email, isUnchanged } = await open();
      type('wrong@example.com');
      press('Remove wrong@example.com');
      expect(email().value).toBe(SECOND);
      expect(isUnchanged()).toBe(true);
    });

    it('goes back to the address of the account when that was not the primary one', async () => {
      const { type, press, email, isUnchanged } = await open([`smtp:${SECOND}`, `SMTP:${FIRST}`]);
      type('wrong@example.com');
      press('Remove wrong@example.com');
      expect(email().value).toBe(SECOND);
      expect(isUnchanged()).toBe(true);
    });

    it('stays when the first alias is added after it', async () => {
      const { type, add, email, save } = await open([]);
      type('right@example.com');
      add('third@example.com');
      expect(email().value).toBe('right@example.com');
      expect(await save()).toEqual({ mail: 'right@example.com', proxyAddresses: ['smtp:third@example.com', 'SMTP:right@example.com'] });
    });

    it('keeps the typed address when the former one is removed, also as the only one', async () => {
      const { type, press, email, save } = await open([`SMTP:${SECOND}`]);
      type('wrong@example.com');
      press(`Remove ${SECOND}`);
      expect(email().value).toBe('wrong@example.com');
      type('right@example.com');
      expect(await save()).toEqual({ mail: 'right@example.com', proxyAddresses: ['SMTP:right@example.com'] });
    });
  });

  it('saves with Ctrl Enter also after a button that went away with what it did', async () => {
    people[0] = person('jane', 'Jane Roe', { mail: 'm@example.com', proxyAddresses: ['SMTP:m@example.com', 'smtp:n@example.com'] });
    await show();
    const inspector = await openUser(/Jane Roe/);
    const star = within(inspector).getByRole('button', { name: 'Make n@example.com the primary address' });
    star.focus();
    fireEvent.click(star);
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ mail: 'n@example.com', proxyAddresses: ['smtp:m@example.com', 'SMTP:n@example.com'] }]));
  });

  it('leaves Ctrl Enter to a dialog in front of it, and to a field of the page', async () => {
    await show();
    const inspector = await openUser(/Jane Roe/);
    fireEvent.change(within(inspector).getByLabelText('Title'), { target: { value: 'Head clerk' } });
    fireEvent.keyDown(screen.getByLabelText('Search users'), { key: 'Enter', ctrlKey: true });
    const front = document.body.appendChild(document.createElement('dialog'));
    const query = vi.spyOn(document, 'querySelectorAll').mockImplementation(((selector: string) => (selector === 'dialog:modal' ? [front] : [])) as never);
    fireEvent.keyDown(document.body, { key: 'Enter', ctrlKey: true });
    query.mockRestore();
    front.remove();
    expect(sent).toEqual([]);
  });

  it('says that an account of a link is gone, and not that it is loading', async () => {
    window.history.replaceState({}, '', '/dashboard/users?id=nobody');
    await show();
    expect(await screen.findByText('This user was not found')).toBeTruthy();
  });

  it('lets a reader read and nothing else', async () => {
    session.role = 'read_only';
    await show();
    fireEvent.click(screen.getByRole('row', { name: /Jane Roe/ }));
    const title = await waitFor(() => within(document.querySelector<HTMLElement>('[data-inspector]')!).getByLabelText('Title'));
    expect(title).toHaveProperty('readOnly', true);
    expect(screen.queryByRole('button', { name: 'Reset password' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Add to a group' })).toBeNull();
  });
});

describe('one session', () => {
  it('opens an account again that was deleted and created once more', async () => {
    await show();
    await openUser(/Jane Roe/);
    const jane = people.shift()!;
    await choose('Jane Roe', /^Delete$/);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete user' }));
    await waitFor(() => expect(window.location.search).toBe(''));

    people.unshift(jane);
    window.history.pushState({}, '', '/dashboard/users?id=jane');
    expect(await screen.findByRole('heading', { name: 'Jane Roe' })).toBeTruthy();
  });

  it('sees a lockout that came after the account was read', async () => {
    await show();
    await openUser(/Jane Roe/);
    people[0] = { ...people[0], accountState: 'locked', lockedAt: '2026-07-01T08:00:00Z' } as unknown as (typeof people)[0];
    allowAddressAction('jane', 'unlock');
    window.history.pushState({}, '', '/dashboard/users?id=jane&action=unlock');
    expect(await screen.findByText('Jane Roe unlocked')).toBeTruthy();
    expect(sent[0].url).toContain('/unlock');
  });

  it('asks before "Open user" replaces an account with unsaved changes', async () => {
    localStorage.setItem('ad-manager-new-user-ou', 'OU=Sales,DC=example,DC=com');
    writes['/api/users'] = (body) => ({ ...body, dn: `CN=${body.displayName},OU=Staff,DC=example,DC=com` });
    await show();
    const inspector = await openUser(/Jane Roe/);
    fireEvent.change(within(inspector).getByLabelText('Title'), { target: { value: 'Head clerk' } });
    fireEvent.click(screen.getByRole('button', { name: 'New user' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('First name'), { target: { value: 'Nora' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create and copy password' }));
    await screen.findByRole('heading', { name: 'Nora created' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Copied' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open user' }));
    expect(await screen.findByText('Discard your changes?')).toBeTruthy();
    expect(window.location.search).toBe('?id=jane');
  });

  it('follows a moved account that the address names by its DN, and drops the old DN from the selection', async () => {
    const [jane] = people;
    writes.bulk = ({ ids, targetOU }) => {
      people[0] = { ...jane, dn: `CN=Jane Roe,${targetOU}` };
      return { results: ids.map((user: string) => ({ user, success: true })) };
    };
    window.history.replaceState({}, '', `/dashboard/users?id=${encodeURIComponent(jane.dn)}`);
    await show();
    select('Jane Roe');
    await choose('Jane Roe', /^Move to OU$/);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Move to/ }));
    fireEvent.click(await within(dialog).findByRole('treeitem', { name: /Sales/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move user' }));
    expect(await screen.findByText('Jane Roe moved to Sales')).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe('?id=jane'));
    expect(screen.queryByText('1 selected')).toBeNull();
    expect(screen.queryByText('This user was not found')).toBeNull();
  });
});

describe('action in the address', () => {
  it('opens the reset once and takes the action out of the address', async () => {
    allowAddressAction('jane', 'reset-password');
    window.history.replaceState({}, '', '/dashboard/users?id=jane&action=reset-password');
    await show();
    expect(await screen.findByRole('heading', { name: 'Reset password for Jane Roe' })).toBeTruthy();
    expect(window.location.search).toBe('?id=jane');
  });

  it('only opens the account when the link did not come from the search', async () => {
    people[0] = { ...people[0], accountState: 'locked', lockedAt: '2026-07-01T08:00:00Z' } as unknown as (typeof people)[0];
    for (const action of ['unlock', 'reset-password']) {
      window.history.replaceState({}, '', `/dashboard/users?id=jane&action=${action}`);
      await show();
      expect(await screen.findByRole('heading', { name: 'Jane Roe' })).toBeTruthy();
      await waitFor(() => expect(window.location.search).toBe('?id=jane'));
      expect(screen.queryByRole('dialog')).toBeNull();
      cleanup();
    }
    expect(sent).toEqual([]);
  });

  it('does not unlock an account that is not locked', async () => {
    allowAddressAction('jane', 'unlock');
    window.history.replaceState({}, '', '/dashboard/users?id=jane&action=unlock');
    await show();
    expect(await screen.findByText('Jane Roe is not locked.')).toBeTruthy();
    expect(sent).toEqual([]);
  });
});
