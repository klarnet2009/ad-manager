import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  createQueryClient,
  QueryClientProvider,
  queryKeys,
  useBulkUsers,
  useDeleteUser,
  useDirectoryNames,
  useDirectorySearch,
  useExport,
  useUnlockUser,
  fetchUsers,
  useResetPassword,
  useSetUserEnabled,
  useUnlinkGpo,
  useUpdateGpoLink,
  useUser,
  useUserList,
  type QueryClient,
} from '@/lib/query';
import { userExportColumns } from '@/lib/utils/export';
import type { GpoRow } from '@/lib/types/dto';

type Call = { method: string; url: URL; body: any };
let calls: Call[];
let routes: (call: Call) => unknown;
let client: QueryClient;

const dn = (name: string) => `CN=${name},OU=Staff,DC=example,DC=com`;
const raw = (name: string, more = {}) => ({ dn: dn(name), cn: name, samAccountName: name, userAccountControl: 512, ...more });
const page = (items: unknown[], more = {}) => ({ items, total: items.length, page: 1, totalPages: 1, ...more });
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const sent = (method: string) => calls.filter((call) => call.method === method);

beforeEach(() => {
  calls = [];
  client = createQueryClient();
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    if (input === '/api/auth/csrf') return Response.json({ token: 't' });
    const call = { method: init.method ?? 'GET', url: new URL(input, 'http://x'), body: init.body && JSON.parse(String(init.body)) };
    calls.push(call);
    const answer = await routes(call);
    return answer instanceof Response ? answer : Response.json(answer ?? { success: true });
  });
});
afterEach(() => {
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('lists', () => {
  it('reads page after page and gives rows their final shape', async () => {
    routes = ({ url }) =>
      url.searchParams.get('page') === '1'
        ? page([raw('Ann', { lastLogon: '2026-01-01T00:00:00Z', lastLogonTimestamp: '2026-02-01T00:00:00Z' })], { total: 400, totalPages: 2, totalIsEstimate: true })
        : page([raw('Ann'), raw('Ben', { userAccountControl: 514 })], { page: 2, totalPages: 2, total: 2 });
    const { result } = renderHook(() => useUserList({ search: 'n' }), { wrapper });
    expect(result.current).toMatchObject({ isLoading: true, total: undefined, rows: [] });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current).toMatchObject({ total: 400, totalIsEstimate: true, hasMore: true });
    expect(result.current.rows[0].lastLogon).toBe('2026-02-01T00:00:00.000Z');
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ search: 'n', page: '1', pageSize: '100' });

    act(() => result.current.loadMore());
    // Ann moved to the second page meanwhile and is there once.
    await waitFor(() => expect(result.current.rows.map((row) => row.name)).toEqual(['Ann', 'Ben']));
    expect(result.current.rows[1].accountState).toBe('disabled');
    expect(result.current).toMatchObject({ hasMore: false, total: 2 });
  });

  it('keeps the old rows, marked as such, while a filter changes', async () => {
    let release = () => {};
    routes = ({ url }) =>
      url.searchParams.get('search') ? new Promise((resolve) => { release = () => resolve(page([raw('Ben')])); }) : page([raw('Ann')]);
    const { result, rerender } = renderHook(({ search }) => useUserList({ search }), { wrapper, initialProps: { search: '' } });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    rerender({ search: 'ben' });
    expect(result.current).toMatchObject({ isUpdating: true, isLoading: false });
    expect(result.current.rows[0].name).toBe('Ann');
    release();
    await waitFor(() => expect(result.current.rows[0].name).toBe('Ben'));
    expect(result.current.isUpdating).toBe(false);
  });

  it('never shows an old "nobody is locked" as the present state', async () => {
    let items: unknown[] = [];
    routes = () => page(items);
    const show = () => renderHook(() => useUserList({ status: 'locked' }), { wrapper });
    const home = show();
    await waitFor(() => expect(home.result.current.isLoading).toBe(false));
    home.unmount();
    items = [raw('Ann')];
    const list = show();
    expect(list.result.current).toMatchObject({ isLoading: true, rows: [] });
    await waitFor(() => expect(list.result.current.rows).toHaveLength(1));
    expect(list.result.current.isLoading).toBe(false);
  });

  it('tells a list that failed from a next page that failed', async () => {
    let fail = true;
    routes = ({ url }) =>
      fail || url.searchParams.get('page') === '2'
        ? Response.json({ error: 'Down', code: 'directory_unavailable' }, { status: 503 })
        : page([raw('Ann')], { total: 300, totalPages: 3 });
    const { result } = renderHook(() => useUserList(), { wrapper });
    await waitFor(() => expect(result.current.failed).toBe('list'));
    expect(result.current.error).toMatchObject({ code: 'directory_unavailable' });
    fail = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.failed).toBe('more'));
    expect(result.current.rows).toHaveLength(1);
  });
});

describe('a list that changes while it is scrolled', () => {
  let names: string[];
  /** Called with the number of the page before it is answered. */
  let before: (page: number) => void;
  const people = (count: number) => Array.from({ length: count }, (_, i) => `u${100 + i}`);
  const reads = () => sent('GET').map((call) => Number(call.url.searchParams.get('page')));
  const shown = (list: { rows: { name: string }[] }) => list.rows.map((row) => row.name);
  beforeEach(() => {
    names = people(5);
    before = () => {};
    routes = ({ method, url }) => {
      if (method !== 'GET') return undefined;
      // Two rows a page. The marks are the rows themselves.
      const n = Number(url.searchParams.get('page'));
      before(n);
      return page(names.slice(n * 2 - 2, n * 2).map((name) => raw(name)), {
        page: n,
        total: names.length,
        totalPages: Math.ceil(names.length / 2),
        order: { before: names.slice(0, n * 2 - 2).join(), after: names.slice(0, n * 2).join() },
      });
    };
  });
  /** Also what was drawn on the way. */
  const show = async () => {
    const drawn: { rows: string[]; total?: number; failed: string | null }[] = [];
    const { result } = renderHook(() => {
      const list = useUserList();
      drawn.push({ rows: shown(list), total: list.total, failed: list.failed });
      return { list, remove: useDeleteUser() };
    }, { wrapper });
    await waitFor(() => expect(result.current.list.rows).toHaveLength(2));
    return { result, drawn };
  };

  it('is read again when somebody deletes a row above, and has everyone', async () => {
    const { result, drawn } = await show();
    names = names.slice(1);
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(shown(result.current.list)).toEqual(['u101', 'u102', 'u103', 'u104']));
    expect(result.current.list).toMatchObject({ total: 4, hasMore: false, failed: null, isLoadingMore: false });
    expect(reads()).toEqual([1, 2, 1, 2]);
    // The old rows stay until the new ones are here, and no list with a hole is drawn.
    const states = drawn.filter(({ rows }) => rows.length > 0);
    expect([...new Set(states.map((state) => JSON.stringify(state)))]).toEqual([
      JSON.stringify({ rows: ['u100', 'u101'], total: 5, failed: null }),
      JSON.stringify({ rows: ['u101', 'u102', 'u103', 'u104'], total: 4, failed: null }),
    ]);
  });

  it('is not read again for a change that moves nobody', async () => {
    const { result } = await show();
    names = [...names, 'u200'];
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(result.current.list.rows).toHaveLength(4));
    expect(result.current.list.total).toBe(6);
    expect(reads()).toEqual([1, 2]);
  });

  it('stops when the changes do not end, keeps its rows and offers another try', async () => {
    const { result } = await show();
    let changes = 0;
    before = () => void (names = [`a${++changes}`, ...people(5)]);
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(result.current.list.failed).toBe('refresh'));
    vi.useRealTimers();
    expect(shown(result.current.list)).toEqual(['u100', 'u101']);
    const count = reads().length;
    expect(count).toBeLessThan(10);
    act(() => result.current.list.loadMore());
    expect(reads()).toHaveLength(count);

    before = () => {};
    act(() => result.current.list.retry());
    await waitFor(() => expect(result.current.list.failed).toBe(null));
    expect(shown(result.current.list)).toEqual(names.slice(0, result.current.list.rows.length));
  });

  it('is read once after an action of the person', async () => {
    const { result } = await show();
    act(() => result.current.list.loadMore());
    await waitFor(() => expect(result.current.list.rows).toHaveLength(4));
    calls = [];
    names = names.slice(1);
    await act(() => result.current.remove.mutateAsync({ dn: dn('u100') }));
    await waitFor(() => expect(shown(result.current.list)).toEqual(['u101', 'u102', 'u103', 'u104']));
    expect(reads()).toEqual([1, 2]);
  });
});

describe('one object', () => {
  it('opens with the row of the list and says so until the object is read', async () => {
    routes = ({ url }) => (url.pathname === '/api/users' ? page([raw('Ann', { title: 'Old' })]) : raw('Ann', { title: 'New' }));
    const { result } = renderHook(({ id }: { id: string | null }) => ({ list: useUserList(), user: useUser(id) }), {
      wrapper,
      initialProps: { id: null as string | null },
    });
    await waitFor(() => expect(result.current.list.rows).toHaveLength(1));
    const opened = renderHook(() => useUser('ANN'), { wrapper });
    expect(opened.result.current).toMatchObject({ isPlaceholderData: true, data: { title: 'Old' } });
    await waitFor(() => expect(opened.result.current.isPlaceholderData).toBe(false));
    expect(opened.result.current.data?.title).toBe('New');
  });
});

describe('changes', () => {
  const renderBoth = <T,>(useChange: () => T) => {
    const useBoth = () => ({ list: useUserList(), change: useChange() });
    return renderHook(useBoth, { wrapper }).result;
  };

  it('shows the new state with the confirmation, before the list is read again', async () => {
    let reads = 0;
    routes = ({ method }) => (method === 'POST' ? undefined : ++reads === 1 ? page([raw('Ann'), raw('Ben')]) : new Promise(() => {}));
    const result = renderBoth(useSetUserEnabled);
    await waitFor(() => expect(result.current.list.rows).toHaveLength(2));
    await act(() => result.current.change.mutateAsync({ dn: dn('Ann'), enabled: false }));
    await waitFor(() => expect(result.current.list.rows.map((row) => row.accountState)).toEqual(['disabled', 'active']));
    // Its own route, because the audit log names the action by it.
    expect(sent('POST')[0]).toMatchObject({ body: { confirm: true } });
    expect(sent('POST')[0].url.pathname).toMatch(/\/disable$/);
    expect(reads).toBe(2);
  });

  it('leaves the rows alone after a refusal, and passes the code on', async () => {
    routes = ({ method }) =>
      method === 'DELETE' ? Response.json({ error: 'Type its name', code: 'name_required' }, { status: 400 }) : page([raw('Ann')]);
    const result = renderBoth(useDeleteUser);
    await waitFor(() => expect(result.current.list.rows).toHaveLength(1));
    await act(() => expect(result.current.change.mutateAsync({ dn: dn('Ann') })).rejects.toMatchObject({ code: 'name_required' }));
    expect(result.current.list.rows).toHaveLength(1);
  });

  it('takes a deleted account out of the list and its count', async () => {
    let reads = 0;
    routes = ({ method }) => (method === 'DELETE' ? undefined : ++reads === 1 ? page([raw('Ann'), raw('Ben')]) : new Promise(() => {}));
    const result = renderBoth(useDeleteUser);
    await waitFor(() => expect(result.current.list.rows).toHaveLength(2));
    await act(() => result.current.change.mutateAsync({ dn: dn('Ann'), confirmName: 'Ann' }));
    await waitFor(() => expect(result.current.list.rows.map((row) => row.name)).toEqual(['Ben']));
    expect(result.current.list.total).toBe(1);
  });

  it('reports an unlock only when the server says that it happened', async () => {
    routes = () => ({ success: true, forceChangeOnNextLogin: false });
    const { result } = renderHook(useResetPassword, { wrapper });
    const reset = await act(() =>
      result.current.mutateAsync({ dn: dn('Ann'), newPassword: 'Secret-1', forceChangeOnNextLogin: true, unlock: true })
    );
    expect(reset).toEqual({ password: 'Secret-1', mustChangePassword: false, unlocked: false, warnings: [] });
  });

  it('unlocks with the body that the server takes', async () => {
    let reads = 0;
    routes = ({ method }) =>
      method === 'POST' ? { success: true, wasLocked: true } : ++reads === 1 ? page([raw('Ann', { accountState: 'locked', lockedAt: '2026-01-01T00:00:00Z' })]) : new Promise(() => {});
    const result = renderBoth(useUnlockUser);
    await waitFor(() => expect(result.current.list.rows[0]?.accountState).toBe('locked'));
    await act(() => result.current.change.mutateAsync({ dn: dn('Ann') }));
    expect(sent('POST')[0].body).toEqual({});
    await waitFor(() => expect(result.current.list.rows[0]).toMatchObject({ accountState: 'active', lockedAt: null }));
  });

  it('splits a large selection and keeps the finished part when a later request fails', async () => {
    const dns = Array.from({ length: 450 }, (_, i) => dn(`u${i}`));
    let requests = 0;
    routes = ({ body }) =>
      ++requests === 2
        ? Response.json({ error: 'Too many requests', code: 'rate_limited' }, { status: 429 })
        : { results: body.ids.map((id: string) => ({ user: id, success: id !== dns[0], error: 'Refused', code: 'refused' })) };
    const { result } = renderHook(useBulkUsers, { wrapper });
    const { done, failed } = await act(() => result.current.mutateAsync({ action: 'enable', dns }));
    expect(requests).toBe(2);
    expect(done).toHaveLength(199);
    expect(failed).toHaveLength(251);
    expect(failed[0]).toEqual({ dn: dns[0], error: 'Refused', code: 'refused' });
    expect(failed[1]).toMatchObject({ dn: dns[200], code: 'rate_limited' });
  });

  it('puts the links of a policy in place from the answer', async () => {
    const link = { targetDN: 'OU=A', targetName: 'A', targetType: 'ou', enabled: false, enforced: false, order: 0 } as const;
    client.setQueryData(queryKeys.gpos.list, [{ id: '{1}', gpoLinks: [{ ...link, enabled: true }] }, { id: '{2}', gpoLinks: [] }]);
    routes = () => ({ success: true, data: [link] });
    const { result } = renderHook(useUpdateGpoLink, { wrapper });
    await act(() => result.current.mutateAsync({ id: '{1}', targetDN: 'OU=A', enabled: false }));
    expect(client.getQueryData<GpoRow[]>(queryKeys.gpos.list)?.map((gpo) => gpo.gpoLinks)).toEqual([[link], []]);
  });

  it('counts a link that is gone already as unlinked, and no other failure', async () => {
    let code = 'not_linked';
    routes = ({ method }) => (method === 'DELETE' ? Response.json({ error: 'No', code }, { status: 400 }) : page([]));
    const { result } = renderHook(useUnlinkGpo, { wrapper });
    await act(() => result.current.mutateAsync({ id: '{1}', targetDN: 'OU=A' }));
    code = 'refused';
    await act(() => expect(result.current.mutateAsync({ id: '{1}', targetDN: 'OU=A' })).rejects.toMatchObject({ code: 'refused' }));
  });

  it('names what was changed, so that an outdated Undo goes', async () => {
    const changed: string[][] = [];
    const listen = (event: Event) => void changed.push((event as CustomEvent<string[]>).detail);
    window.addEventListener('app:directory-changed', listen);
    routes = ({ url }) => (url.pathname.endsWith('/bulk') ? { results: [{ user: dn('Ann'), success: true }, { user: dn('Ben'), success: false }] } : { success: true });
    const { result } = renderHook(() => ({ bulk: useBulkUsers(), one: useSetUserEnabled(), link: useUnlinkGpo() }), { wrapper });
    await act(() => result.current.one.mutateAsync({ dn: dn('Ann'), enabled: false }));
    await act(() => result.current.bulk.mutateAsync({ action: 'disable', dns: [dn('Ann'), dn('Ben')] }));
    await act(() => result.current.link.mutateAsync({ id: '{1}', targetDN: 'OU=A' }));
    expect(changed).toEqual([[dn('Ann')], [dn('Ann')], ['{1} OU=A']]);
    window.removeEventListener('app:directory-changed', listen);
  });
});

describe('export', () => {
  const files: string[] = [];
  beforeEach(() => {
    files.length = 0;
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = (blob: Blob) => (void blob.text().then((text) => files.push(text)), 'blob:x');
      static revokeObjectURL = () => {};
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  it('writes the whole filter, not the loaded rows, and records it', async () => {
    routes = ({ url }) => {
      if (url.pathname === '/api/audit/exports') return undefined;
      const n = Number(url.searchParams.get('page'));
      return page([raw(`u${n}`)], { page: n, totalPages: 3, total: 3 });
    };
    const { result } = renderHook(() => useExport('users'), { wrapper });
    const done = await act(() =>
      result.current.exportCsv({
        columns: userExportColumns,
        fetchPage: (request) => fetchUsers({ status: 'disabled' }, request),
        filter: 'Status: Disabled',
      })
    );
    expect(done).toEqual({ count: 3, limited: false });
    expect(sent('GET').map((call) => call.url.searchParams.get('status'))).toEqual(['disabled', 'disabled', 'disabled']);
    expect(sent('POST').map((call) => call.body)).toEqual([{ list: 'users', count: 3, filter: 'Status: Disabled' }]);
    await waitFor(() => expect(files[0]?.split('\n')).toHaveLength(4));
  });

  it('writes no file when a page fails', async () => {
    routes = ({ url }) =>
      url.searchParams.get('page') === '1' ? page([raw('a')], { totalPages: 2 }) : Response.json({ error: 'Down' }, { status: 503 });
    const { result } = renderHook(() => useExport('users'), { wrapper });
    await act(() =>
      expect(result.current.exportCsv({ columns: userExportColumns, fetchPage: (request) => fetchUsers({}, request) })).rejects.toThrow('Down')
    );
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(sent('POST')).toEqual([]);
  });
});

describe('search and names', () => {
  it('searches all kinds after a pause and names the kind that failed', async () => {
    routes = ({ url }) =>
      url.pathname === '/api/groups'
        ? Response.json({ error: 'Down' }, { status: 503 })
        : page([raw(url.pathname === '/api/users' ? 'Ann' : 'ANN-PC')]);
    const { result, rerender } = renderHook(({ text }) => useDirectorySearch(text), { wrapper, initialProps: { text: 'a' } });
    expect(result.current).toMatchObject({ isIdle: true, hits: [], isSearching: false });
    rerender({ text: 'an' });
    expect(result.current.isSearching).toBe(true);
    rerender({ text: 'ann' });
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(result.current.hits.map((hit) => [hit.kind, hit.name])).toEqual([['user', 'Ann'], ['computer', 'ANN-PC']]);
    expect(result.current.failed).toEqual(['group']);
    expect(calls.map((call) => call.url.searchParams.get('search'))).toEqual(['ann', 'ann', 'ann']);
  });

  it('does not take a contact or an account of another domain for a user', async () => {
    routes = () => ({ items: [{ dn: dn('Ann'), cn: 'Ann', samAccountName: 'ann', type: 'user' }, { dn: dn('S-1-5-21'), cn: 'S-1-5-21', samAccountName: '', type: 'user' }] });
    const { result } = renderHook(() => useDirectoryNames([dn('Ann'), dn('S-1-5-21')]), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect([...result.current.names.values()].map(({ kind }) => kind)).toEqual(['user', 'unknown']);
  });

  it('resolves names in parts that the server accepts', async () => {
    const dns = Array.from({ length: 201 }, (_, i) => dn(`u${i}`));
    routes = ({ body }) => ({ items: body.dns.map((item: string) => ({ dn: item, displayName: item.slice(3, 7), type: 'group' })) });
    const { result } = renderHook(() => useDirectoryNames(dns), { wrapper });
    await waitFor(() => expect(result.current.names.size).toBe(201));
    expect(calls.map((call) => call.body.dns.length)).toEqual([200, 1]);
    expect(result.current.names.get(dns[200].toLowerCase())).toMatchObject({ name: 'u200', kind: 'group' });
  });
});
