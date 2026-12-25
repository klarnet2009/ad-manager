import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { installTopLayer } from '../helpers/top-layer';

const session = vi.hoisted(() => ({ role: 'admin' }));
const redirect = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', async () => ({ ...(await import('../helpers/navigation')), redirect }));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: session.role, samAccountName: 'me', displayName: 'Me' }, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import PoliciesPage from '@/app/dashboard/policies/page';
import PolicyPage from '@/app/dashboard/policies/[id]/page';
import PoliciesByOuPage from '@/app/dashboard/policies/by-ou/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const DC = 'DC=example,DC=com';
const STAFF = `OU=Staff,${DC}`;
const SALES = `OU=Sales,${STAFF}`;
const GUEST = `OU=Guests,${DC}`;
const DRIVES = '{AAAAAAAA-1111-2222-3333-444444444444}';
const EDGE = '{BBBBBBBB-1111-2222-3333-444444444444}';
const BASE = '{CCCCCCCC-1111-2222-3333-444444444444}';
const key = (id: string) => id.replace(/[{}]/g, '').toLowerCase();

type Link = { targetDN: string; targetName: string; targetType: string; enabled: boolean; enforced: boolean; order: number };
const link = (targetDN: string, more: Partial<Link> = {}): Link => ({
  targetDN,
  targetName: targetDN === DC ? 'example.com' : targetDN.slice(3).split(',')[0],
  targetType: targetDN === DC ? 'domain' : 'ou',
  enabled: true,
  enforced: false,
  order: 1,
  ...more,
});
const policy = (id: string, name: string, gpoLinks: Link[] | null, more: object = {}) => ({
  id, name, distinguishedName: `CN=${id},CN=Policies,CN=System,${DC}`, description: '', status: 'All Enabled', version: 65538,
  created: '2026-01-01T00:00:00Z', modified: '2026-02-01T00:00:00Z', domain: '', sysvolPath: 'SYSVOL-PATH', machineSettings: [], userSettings: [], settingsCategories: [],
  gpoLinks, ...more,
});

let policies: ReturnType<typeof policy>[];
/** What a write gets back, or how the server fails. */
let write: (method: string, url: string, body: any) => Response | Promise<Response> | object;
let failing: RegExp | null;
let sent: { method: string; url: string; body: any }[];
let reads: string[];

beforeAll(() => {
  installTopLayer();
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => {
  session.role = 'admin';
  redirect.mockReset();
  window.history.replaceState({}, '', '/dashboard/policies');
  policies = [
    policy(DRIVES, 'Mapped drives', [link(SALES)], { description: 'For the departments' }),
    policy(EDGE, 'Edge', [link(STAFF), link(SALES, { order: 2, enabled: false })]),
    policy(BASE, 'Baseline', [link(DC)]),
  ];
  sent = [];
  reads = [];
  failing = null;
  write = () => ({ success: true });
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const url = decodeURIComponent(String(input));
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ method, url, body });
      const answer = await write(method, url, body);
      return answer instanceof Response ? answer : Response.json(answer);
    }
    reads.push(url);
    if (failing?.test(url)) return Response.json({ error: 'The directory is not available', code: 'directory_unavailable' }, { status: 503 });
    if (url === '/api/gpo') {
      const items = policies.map(({ sysvolPath: _path, machineSettings: _machine, userSettings: _user, ...row }) => row);
      return Response.json({ success: true, items, total: items.length });
    }
    if (url === '/api/ous/gpo-overview') {
      const targets = [...new Set(policies.flatMap((gpo) => gpo.gpoLinks?.map(({ targetDN }) => targetDN) ?? []))];
      const data = targets.map((targetDN) => ({
        ...link(targetDN),
        links: policies.flatMap((gpo) => gpo.gpoLinks?.filter((one) => one.targetDN === targetDN).map((one) => ({ ...one, gpoId: key(gpo.id), gpoName: gpo.name })) ?? []).sort((a, b) => a.order - b.order),
      }));
      return Response.json({ success: true, data });
    }
    if (url === '/api/ous') {
      const ou = (dn: string, more: object = {}) => ({ dn, name: dn.slice(3).split(',')[0], linkedPolicies: [], ...more });
      const linkedPolicies = [{ gpoId: EDGE, gpoName: 'Edge', enabled: true, enforced: false, order: 1 }];
      return Response.json({ items: [ou(STAFF, { linkedPolicies }), ou(SALES, { blocksInheritance: true }), ou(GUEST)], baseDN: DC });
    }
    if (url.endsWith('/history')) return Response.json({ success: true, data: [] });
    const gpo = policies.find(({ id }) => url.toLowerCase() === `/api/gpo/${key(id)}`);
    return gpo ? Response.json(gpo) : Response.json({ error: 'GPO not found', code: 'not_found' }, { status: 404 });
  });
});
afterEach(cleanup);

const show = async (query = '') => {
  window.history.replaceState({}, '', `/dashboard/policies${query}`);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <PoliciesPage />
      </ToastProvider>
    </QueryClientProvider>
  );
};
const inspector = () => within(document.querySelector<HTMLElement>('[data-inspector]')!);
/** Until the policy itself is read, the fields take nothing. */
const openPolicy = async (name: string) => {
  fireEvent.click(await screen.findByRole('row', { name: new RegExp(name) }));
  await waitFor(() => expect(inspector().getByText('SYSVOL-PATH')).toBeTruthy());
};
const toggle = (name: string) => inspector().findByRole<HTMLInputElement>('switch', { name });
const rowTexts = () => screen.getAllByRole('row').filter((row) => row.dataset.index).map((row) => row.textContent);

describe('the list', () => {
  it('shows links that could not be read as unknown, sorts them last, and does not offer to link', async () => {
    policies[0].gpoLinks = null;
    policies.push(policy('{D}', 'Unused', []));
    await show('?sort=links');
    const row = await screen.findByRole('row', { name: /Mapped drives/ });
    expect(row.textContent).toContain('Unknown');
    expect(rowTexts()[0]).toMatch(/Unused.*Not linked/);
    expect(rowTexts().at(-1)).toContain('Mapped drives');
    fireEvent.click(within(row).getByRole('button', { name: 'Link Mapped drives to an OU' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await openPolicy('Mapped drives');
    expect(inspector().getByText('The links could not be read')).toBeTruthy();
    expect(inspector().getByRole('button', { name: 'Link to OU' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps view, search and status in the address and finds a policy by its GUID', async () => {
    await show(`?search=${encodeURIComponent(EDGE)}`);
    await waitFor(() => expect(rowTexts()).toHaveLength(1));
    fireEvent.click(screen.getByRole('radio', { name: 'By OU' }));
    expect(window.location.search).toContain('view=ou');
    fireEvent.click(screen.getByRole('radio', { name: 'By policy' }));
    expect(window.location.search).not.toContain('view');
  });

  it('says that loading failed, never that there is no policy', async () => {
    failing = /^\/api\/gpo$/;
    await show();
    expect(await screen.findByText('Group Policies could not be loaded')).toBeTruthy();
    expect(screen.queryByText(/No policy/)).toBeNull();
  });

  it('leads the former addresses to the same place', async () => {
    PoliciesByOuPage();
    expect(redirect).toHaveBeenLastCalledWith('/dashboard/policies?view=ou');
    await PolicyPage({ params: Promise.resolve({ id: encodeURIComponent(DRIVES) }) });
    expect(redirect).toHaveBeenLastCalledWith(`/dashboard/policies?id=${key(DRIVES)}`);
  });
});

describe('by OU', () => {
  it('groups the links by OU in link order and marks blocked inheritance', async () => {
    await show('?view=ou');
    await screen.findByText('Staff / Sales');
    expect(await screen.findByText(/Inheritance blocked/)).toBeTruthy();
    expect(rowTexts().map((text) => text!.replace(/Link order.*/, ''))).toEqual(['Baseline', 'Edge', 'Mapped drives', 'Edge']);
  });

  it('does not deny an OU that exists and has no link of its own', async () => {
    await show('?view=ou&search=guests');
    expect(await screen.findByText('No policy is linked directly to Guests')).toBeTruthy();
    expect(screen.getByText(/can still apply there/)).toBeTruthy();
  });

  it('tells what the status filter hides from what does not exist', async () => {
    await show('?view=ou&search=sales&status=User+Disabled');
    expect(await screen.findByText('No link that matches “sales” is to a policy with the status “user settings disabled”')).toBeTruthy();
    expect(screen.getByText('2 links match without the status filter.')).toBeTruthy();
  });

  it('finds a policy that is not linked, and denies only what is nowhere', async () => {
    policies.push(policy('{D}', 'Old proxy', []));
    await show('?view=ou&search=old+proxy');
    expect(await screen.findByText('Old proxy is not linked to the domain or an OU')).toBeTruthy();
    cleanup();
    await show('?view=ou&search=zzzz');
    expect(await screen.findByText('No OU or policy matches “zzzz”')).toBeTruthy();
  });

  it('does not filter by a status that it could not read', async () => {
    failing = /^\/api\/gpo$/;
    await show('?view=ou&status=User+Disabled');
    expect(await screen.findByText('The policy links could not be loaded')).toBeTruthy();
    expect(screen.queryByText(/No OU has/)).toBeNull();
  });

  it('says what is missing when the OUs could not be loaded', async () => {
    failing = /^\/api\/ous$/;
    await show('?view=ou');
    expect(await screen.findByText(/blocked inheritance and OUs without a link are not shown/)).toBeTruthy();
    expect(rowTexts()).toHaveLength(4);
  });

  it('names OUs without a link also beside others that match', async () => {
    await show('?view=ou&search=s');
    await screen.findByText('Staff / Sales');
    expect(await screen.findByText('No policy is linked directly to Guests.')).toBeTruthy();
  });

  it('shows an error when the links could not be read', async () => {
    failing = /gpo-overview/;
    await show('?view=ou');
    expect(await screen.findByText('The policy links could not be loaded')).toBeTruthy();
    expect(screen.queryByText(/No OU/)).toBeNull();
  });

  it('opens the pressed row when a policy is on several OUs', async () => {
    await show('?view=ou');
    const rows = await screen.findAllByRole('row', { name: /Edge/ });
    fireEvent.click(rows[1]);
    await waitFor(() => expect(screen.getAllByRole('row', { name: /Edge/ })[1].dataset.open).toBe('true'));
    expect(rows[0].dataset.open).toBeUndefined();
    expect(window.location.search).toContain(`id=${key(EDGE)}`);
  });
});

describe('links', () => {
  it('moves the switch at once, names the change and takes it back', async () => {
    let release = () => {};
    write = (_method, _url, body) =>
      new Promise((resolve) => {
        release = () => {
          policies[0].gpoLinks = [link(SALES, { enforced: body.enforced })];
          resolve(Response.json({ success: true, data: policies[0].gpoLinks }));
        };
      });
    await show();
    await openPolicy('Mapped drives');
    fireEvent.click(await toggle('Enforced: link to Staff / Sales'));
    expect((await toggle('Enforced: link to Staff / Sales')).checked).toBe(true);
    await waitFor(() => expect(sent).toHaveLength(1));
    release();
    expect(await screen.findByText(/^Mapped drives is enforced on Staff/)).toBeTruthy();
    expect((await toggle('Enforced: link to Staff / Sales')).checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    release();
    expect(await screen.findByText(/^Mapped drives is no longer enforced on Staff/)).toBeTruthy();
    expect(sent.map(({ method, body }) => [method, body])).toEqual([
      ['PATCH', { targetDN: SALES, enforced: true }],
      ['PATCH', { targetDN: SALES, enforced: false }],
    ]);
    expect(sent[0].url).toBe(`/api/gpo/${DRIVES}/links`);
  });

  it('puts the switch back and says why when the directory refuses', async () => {
    write = () => Response.json({ error: 'The directory refused', code: 'refused' }, { status: 400 });
    await show();
    await openPolicy('Mapped drives');
    fireEvent.click(await toggle('Enabled: link to Staff / Sales'));
    expect(await inspector().findByText('The directory refused')).toBeTruthy();
    expect((await toggle('Enabled: link to Staff / Sales')).checked).toBe(true);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('keeps the new state and warns when the change was made but the links could not be read again', async () => {
    write = () => {
      failing = /./; // the reads after it fail as well
      return { success: true, data: null, warnings: ['The links could not be read again'] };
    };
    await show();
    await openPolicy('Mapped drives');
    fireEvent.click(await toggle('Enabled: link to Staff / Sales'));
    expect(await screen.findByText('The links could not be read again')).toBeTruthy();
    expect((await toggle('Enabled: link to Staff / Sales')).checked).toBe(false);
  });

  it('asks before a change that reaches the domain controllers', async () => {
    await show();
    await openPolicy('Baseline');
    fireEvent.click(await toggle('Enabled: link to example.com'));
    expect(await screen.findByText('Disable the link to example.com?')).toBeTruthy();
    expect(sent).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((await toggle('Enabled: link to example.com')).checked).toBe(true);
    fireEvent.click(await toggle('Enabled: link to example.com'));
    fireEvent.click(await screen.findByRole('button', { name: 'Disable link' }));
    await waitFor(() => expect(sent[0]?.body).toEqual({ targetDN: DC, enabled: false }));
  });

  it('unlinks at once and restores the link as it was', async () => {
    write = (method) => {
      policies[1].gpoLinks = method === 'DELETE' ? [link(STAFF)] : [link(STAFF), link(SALES, { order: 2, enabled: false })];
      return { success: true, data: policies[1].gpoLinks };
    };
    await show();
    await openPolicy('Edge');
    fireEvent.click(inspector().getByRole('button', { name: 'Unlink from Staff / Sales' }));
    expect(inspector().queryByRole('button', { name: 'Unlink from Staff / Sales' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await inspector().findByRole('button', { name: 'Unlink from Staff / Sales' })).toBeTruthy();
    expect(sent[1]).toMatchObject({ method: 'POST', body: { targetDN: SALES, enabled: false, enforced: false, order: 2, onlyNew: true } });
  });
});

describe('the link dialog', () => {
  const choose = async (name: string) => {
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Domain or OU/ }));
    const search = await screen.findByRole('combobox', { name: 'Search organizational units' });
    fireEvent.change(search, { target: { value: name } });
    await screen.findByRole('treeitem', { name: new RegExp(name) });
    fireEvent.keyDown(search, { key: 'Enter' });
  };
  const submit = () => within(screen.getByRole('dialog')).getByRole<HTMLButtonElement>('button', { name: 'Link policy' });

  it('starts empty, refuses an OU that is linked, and adds a new link last and enabled', async () => {
    await show();
    await openPolicy('Mapped drives');
    fireEvent.click(inspector().getByRole('button', { name: 'Link to OU' }));
    expect(submit().disabled).toBe(true);
    await choose('Sales');
    expect(screen.getByRole('treeitem', { name: /Sales.*Linked/ }).getAttribute('aria-disabled')).toBe('true');
    expect(submit().disabled).toBe(true);

    const search = screen.getByRole('combobox', { name: 'Search organizational units' });
    fireEvent.change(search, { target: { value: 'Staff' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(submit().disabled).toBe(false));
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Link order' }).selectedOptions[0].text).toBe('2, last');
    fireEvent.click(submit());
    await waitFor(() => expect(sent[0]?.body).toEqual({ targetDN: STAFF, enabled: true, enforced: false, onlyNew: true }));
    expect(await screen.findByText('Mapped drives linked to Staff')).toBeTruthy();
  });

  it('offers the domain, says whom that reaches, and counts the policies that are linked there', async () => {
    await show();
    await openPolicy('Mapped drives');
    fireEvent.click(inspector().getByRole('button', { name: 'Link to OU' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Domain or OU/ }));
    await waitFor(() => expect(screen.getAllByRole('treeitem')[0].textContent).toBe('example.com'));
    const search = screen.getByRole('combobox', { name: 'Search organizational units' });
    fireEvent.change(search, { target: { value: 'example' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(screen.getByText(/every user and computer in the domain, including the domain controllers/)).toBeTruthy();
    // Baseline is there already.
    await waitFor(() => expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Link order' }).selectedOptions[0].text).toBe('2, last'));
    fireEvent.click(submit());
    await waitFor(() => expect(sent[0]?.body).toEqual({ targetDN: DC, enabled: true, enforced: false, onlyNew: true }));
    expect(await screen.findByText('Mapped drives linked to example.com')).toBeTruthy();
  });

  it('does not say that a policy is the only one on the domain when that could not be read', async () => {
    failing = /gpo-overview/;
    await show();
    await openPolicy('Mapped drives');
    fireEvent.click(inspector().getByRole('button', { name: 'Link to OU' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Domain or OU/ }));
    fireEvent.click(await screen.findByRole('treeitem', { name: 'example.com' }));
    await waitFor(() => expect(reads.some((url) => url.includes('gpo-overview'))).toBe(true));
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Link order' }).selectedOptions[0].text).toBe('Last');
  });

  it('marks the domain as linked when it is', async () => {
    await show();
    await openPolicy('Baseline');
    fireEvent.click(inspector().getByRole('button', { name: 'Link to OU' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Domain or OU/ }));
    const domain = await screen.findByRole('treeitem', { name: /example\.com/ });
    expect(domain.textContent).toContain('Linked');
    fireEvent.click(domain);
    expect(submit().disabled).toBe(true);
  });

  it('stays open with the choice when linking fails', async () => {
    write = () => Response.json({ error: 'This policy is already linked there, so nothing was changed', code: 'conflict' }, { status: 400 });
    await show();
    fireEvent.click(within(await screen.findByRole('row', { name: /Mapped drives/ })).getByRole('button', { name: /Link Mapped drives/ }));
    await choose('Guests');
    fireEvent.click(submit());
    const dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText(/already linked there/)).toBeTruthy();
    expect(dialog.getByRole('button', { name: /Guests/ })).toBeTruthy();
  });
});

describe('editing', () => {
  it('sends only what was changed', async () => {
    write = () => {
      policies[0].description = 'S: and P:';
      return { success: true, data: policies[0] };
    };
    await show();
    await openPolicy('Mapped drives');
    fireEvent.change(inspector().getByRole('textbox', { name: /Description/ }), { target: { value: 'S: and P:' } });
    fireEvent.click(await inspector().findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Mapped drives saved')).toBeTruthy();
    expect(sent).toEqual([{ method: 'PUT', url: `/api/gpo/${DRIVES}`, body: { description: 'S: and P:' } }]);
    expect(inspector().queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('warns when the policy was saved but could not be read again', async () => {
    write = () => {
      failing = /^\/api\/gpo/;
      return { success: true, data: null, warnings: ['The policy could not be read again'] };
    };
    await show();
    await openPolicy('Mapped drives');
    fireEvent.change(inspector().getByRole('combobox', { name: /Status/ }), { target: { value: 'All Disabled' } });
    fireEvent.click(await inspector().findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The policy could not be read again')).toBeTruthy();
    expect(sent[0].body).toEqual({ flags: 3 });
    // The old value would look as if nothing had been saved.
    expect(inspector().getByRole<HTMLSelectElement>('combobox', { name: /Status/ }).value).toBe('All Disabled');
  });

  it('refuses an empty name before anything is sent', async () => {
    await show();
    await openPolicy('Mapped drives');
    fireEvent.change(inspector().getByRole('textbox', { name: /Name/ }), { target: { value: ' ' } });
    fireEvent.click(await inspector().findByRole('button', { name: 'Save' }));
    expect(await inspector().findByText('Enter a name')).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it('gives an operator the facts and the history, and a reader only the facts', async () => {
    session.role = 'operator';
    await show(`?id=${key(DRIVES)}`);
    await waitFor(() => expect(inspector().getByRole('button', { name: 'History' })).toBeTruthy());
    expect(inspector().queryByRole('switch')).toBeNull();
    expect(inspector().queryByRole('button', { name: 'Link to OU' })).toBeNull();
    expect(inspector().getByRole('textbox', { name: /Name/ }).hasAttribute('readonly')).toBe(true);
    cleanup();
    session.role = 'read_only';
    reads = [];
    await show(`?id=${key(DRIVES)}`);
    await waitFor(() => expect(inspector().getByRole('button', { name: 'Details' })).toBeTruthy());
    expect(inspector().queryByRole('button', { name: 'History' })).toBeNull();
    expect(reads.some((url) => url.endsWith('/history'))).toBe(false);
  });

  it('asks for the history once when loading it fails', async () => {
    failing = /history/;
    await show(`?id=${key(DRIVES)}`);
    expect(await screen.findByText('The history could not be loaded')).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(reads.filter((url) => url.endsWith('/history'))).toHaveLength(1);
  });
});
