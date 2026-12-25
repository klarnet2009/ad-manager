// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-audit-paging`;
});
const mocks = vi.hoisted(() => ({ role: 'admin', changes: [] as Record<string, unknown>[] }));
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => ({ dn: 'CN=Anna,DC=example,DC=com', samAccountName: 'anna', displayName: 'Anna', role: mocks.role }),
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/ldap', () => ({
  getLDAPConfig: () => ({ searchBase: 'DC=example,DC=com' }),
  getCachedList: (_key: string, load: () => unknown) => load(),
  withLdap: async (operation: (client: unknown) => unknown) => operation({ search: async () => ({ searchEntries: mocks.changes }) }),
}));
vi.mock('@/lib/utils/csrf', () => ({ withCSRFValidation: (handler: unknown) => handler }));

import db from '@/lib/db/sqlite';
import { dnTimeline, logAuditEvent } from '@/lib/services/audit.service';
import { GET as list } from '@/app/api/audit/route';
import { GET as one } from '@/app/api/audit/[id]/route';
import { POST as recordExport } from '@/app/api/audit/exports/route';

const NOW = Date.UTC(2026, 11, 23, 12);
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000);
const JANE = 'CN=Jane,OU=Staff,DC=example,DC=com';
const SALES = 'CN=Sales,OU=Groups,DC=example,DC=com';

const request = (path: string, body?: object) =>
  new NextRequest(`https://ad.example.com${path}`, {
    headers: { cookie: '__Host-ad-manager-session=token' },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  });
const page = async (query: string) => (await list(request(`/api/audit?page=1&${query}`))).json();
const record = async (minutesAgo: number, ...event: Parameters<typeof logAuditEvent>) => {
  vi.setSystemTime(at(minutesAgo));
  const { id } = await logAuditEvent(...event);
  vi.setSystemTime(NOW);
  return id;
};
/** An object that AD says was changed. */
const changed = (minutesAgo: number, name: string) => ({
  dn: `CN=${name},DC=example,DC=com`, cn: name, objectClass: 'user', whenCreated: '20200101000000.0Z',
  whenChanged: `${at(minutesAgo).toISOString().replace(/\D/g, '').slice(0, 14)}.0Z`, uSNChanged: name,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  db.prepare('DELETE FROM audit_log').run();
  mocks.role = 'admin';
  mocks.changes = [];
  return () => vi.useRealTimers();
});

describe('GET /api/audit with pages', () => {
  it('puts both sources in one order, with each row on exactly one page', async () => {
    for (let i = 0; i < 11; i++) await record(i * 10, 'user_modified', 'user', `app${i}`, 'Anna');
    mocks.changes = [5, 25, 26, 95, 200, 300].map((minutes) => changed(minutes, `ad${minutes}`));
    const all = (await page('pageSize=1000')).items.map((e: { objectName: string }) => e.objectName);
    expect(all).toEqual([
      'app0', 'ad5', 'app1', 'app2', 'ad25', 'ad26', 'app3', 'app4', 'app5', 'app6', 'app7', 'app8', 'app9', 'ad95', 'app10', 'ad200', 'ad300',
    ]);
    for (const size of [1, 3, 4, 7, 16]) {
      const seen: string[] = [];
      for (let number = 1; number <= Math.ceil(17 / size); number++) {
        const answer = await (await list(request(`/api/audit?page=${number}&pageSize=${size}`))).json();
        expect(answer).toMatchObject({ total: 17, page: number, totalPages: Math.ceil(17 / size), directoryScan: 'complete', retentionDays: 90 });
        seen.push(...answer.items.map((e: { objectName: string }) => e.objectName));
      }
      expect(seen, `page size ${size}`).toEqual(all);
    }
  });

  it('filters on the server, by action, person, outcome, text and time', async () => {
    await record(1, 'user_disabled', 'user', 'Jane', 'o.operator (Olga)', { objectDn: JANE });
    await record(2, 'user_enabled', 'user', 'Jane', 'a.admin (Anna)', { objectDn: JANE });
    await record(3, 'user_deleted', 'user', '100% Bob', 'a.admin (Anna)', { success: false });
    mocks.changes = [changed(4, 'ad4')];
    const names = async (query: string) =>
      (await page(query)).items.map((e: { action: string; objectName: string }) => `${e.action} ${e.objectName}`);

    expect(await names('action=user_disabled,user_deleted')).toEqual(['user_disabled Jane', 'user_deleted 100% Bob']);
    expect(await names('actor=OLGA')).toEqual(['user_disabled Jane']);
    expect(await names('success=false')).toEqual(['user_deleted 100% Bob']);
    expect(await names('search=100%25')).toEqual(['user_deleted 100% Bob']);
    expect(await names('search=_')).toEqual([]);
    expect(await names('search=ad4')).toEqual(['user_modified ad4']);
    expect(await names(`from=${at(2.5).toISOString()}&to=${at(1.5).toISOString()}&source=app`)).toEqual(['user_enabled Jane']);
    expect((await page('source=app')).directoryScan).toBe('skipped');
  });

  it('finds the history of an object also in events about its group, its member or its move', async () => {
    await record(1, 'group_member_added', 'user', 'Jane', 'Anna', { objectDn: JANE, relatedDn: SALES });
    await record(2, 'group_member_removed', 'group', 'Sales', 'Anna', { objectDn: SALES, relatedDn: JANE });
    await record(3, 'object_moved', 'user', 'Jane', 'Anna', { objectDn: 'CN=Jane,OU=Old,DC=example,DC=com', relatedDn: JANE });
    await record(4, 'user_modified', 'user', 'Bob', 'Anna', { objectDn: 'CN=Bob,DC=example,DC=com' });

    const { items } = await page(`source=app&dn=${encodeURIComponent(JANE.toLowerCase())}`);
    expect(items).toHaveLength(3);
    const membership = { group: { dn: SALES, name: 'Sales' }, member: { dn: JANE, name: 'Jane' } };
    expect(items[0]).toMatchObject(membership);
    expect(items[1]).toMatchObject(membership);
    expect(items[2]).toMatchObject({ newDn: JANE });
  });

  it('hides only the directory change that an event of this app describes', async () => {
    await record(10, 'group_member_added', 'user', 'Jane', 'Anna', { objectDn: JANE, relatedDn: 'CN=team,DC=example,DC=com' });
    await record(20, 'user_modified', 'user', 'x', 'Anna', { objectDn: 'CN=x,DC=example,DC=com', success: false });
    mocks.changes = [changed(10, 'Team'), changed(20, 'x'), changed(12, 'Jane')];
    const { items } = await page('pageSize=50');
    // A failed write changed nothing, and two minutes later it was somebody else.
    expect(items.filter((e: { id: string }) => e.id.startsWith('ad-')).map((e: { objectName: string }) => e.objectName)).toEqual(['Jane', 'x']);
  });

  it('shows a directory change although its object was exported or signed in at that time', async () => {
    await record(10, 'export', 'group', 'Team', 'Olga', { objectDn: 'CN=Team,DC=example,DC=com' });
    await record(10, 'login', 'user', 'Jane', 'Jane', { objectDn: JANE });
    mocks.changes = [changed(10, 'Team'), changed(10, 'Jane')];
    const { items } = await page('pageSize=50');
    expect(items.filter((e: { id: string }) => e.id.startsWith('ad-'))).toHaveLength(2);
  });

  it('hides the change of an OU that a policy link made, and names the OU', async () => {
    const gpo = 'CN={1},CN=Policies,CN=System,DC=example,DC=com';
    await record(10, 'gpo_linked', 'gpo', 'Baseline', 'Anna', { objectDn: gpo, relatedDn: 'CN=staff,DC=example,DC=com' });
    mocks.changes = [changed(10, 'Staff')];
    const { items } = await page('');
    expect(items).toHaveLength(1);
    expect(items[0].linkedTo).toEqual({ dn: 'CN=staff,DC=example,DC=com', name: 'staff' });
  });

  it('knows its own change also after an OU above the object got another name', async () => {
    const [before, after] = ['OU=IT,DC=example,DC=com', 'OU=Tech,DC=example,DC=com'];
    await record(10, 'user_modified', 'user', 'Bob', 'Anna', { objectDn: `CN=Bob,${before}` });
    await record(5, 'ou_modified', 'ou', 'IT', 'Anna', { objectDn: before, relatedDn: after });
    // Eve was changed in the same second, but not by this app.
    mocks.changes = ['Bob', 'Eve'].map((name) => ({ ...changed(10, name), dn: `CN=${name},${after}` }));
    const { items } = await page('pageSize=50');
    expect(items.map((e: { objectName: string }) => e.objectName)).toEqual(['IT', 'Bob', 'Eve']);
    expect(items[1]).toMatchObject({ performedBy: 'Anna', currentDn: `CN=Bob,${after}` });
  });

  it('follows each new name at once, and forgets names that the log no longer holds', async () => {
    const dn = (ou: string) => `CN=Bob,OU=${ou},DC=example,DC=com`;
    const now = async () => (await page('source=app&action=user_modified')).items.map((e: { currentDn?: string }) => e.currentDn);
    const move = (minutesAgo: number, from: string, to: string) =>
      record(minutesAgo, 'object_moved', 'user', 'Bob', 'Anna', { objectDn: dn(from), relatedDn: dn(to) });
    await record(60, 'user_modified', 'user', 'Bob', 'Anna', { objectDn: dn('A') });
    expect(await now()).toEqual([undefined]);
    const first = await move(50, 'A', 'B');
    expect(await now()).toEqual([dn('B')]);
    await move(30, 'C', 'D');
    expect(await now()).toEqual([dn('B')]);
    // The clock was set back: this move is the older one of the two.
    await move(40, 'B', 'C');
    expect(await now()).toEqual([dn('D')]);
    // Deleted while a new row arrives, so the number of rows stays the same.
    db.prepare('DELETE FROM audit_log WHERE id = ?').run(first);
    await record(1, 'login', 'system', 'Anna', 'Anna');
    expect(await now()).toEqual([undefined]);
  });

  it('goes no further back than the log keeps', async () => {
    const day = 24 * 60;
    await record(91 * day, 'user_modified', 'user', 'too old', 'Anna');
    await record(80 * day, 'user_modified', 'user', 'old', 'Anna');
    expect((await page('days=3650&source=app')).items.map((e: { objectName: string }) => e.objectName)).toEqual(['old']);
    expect((await page('from=2020-01-01T00:00:00Z&source=app')).total).toBe(1);
  });

  it('says when AD returned only the first part of the changes', async () => {
    mocks.changes = Array.from({ length: 500 }, (_, i) => changed(30, `u${i}`));
    expect((await page('pageSize=1')).directoryScan).toBe('limited');
    expect((await list(request('/api/audit'))).headers.get('X-Directory-Scan')).toBe('limited');
  });

  it('does not say so when the server returned all of them in spite of the limit', async () => {
    mocks.changes = Array.from({ length: 536 }, (_, i) => changed(30, `u${i}`));
    expect(await page('pageSize=1')).toMatchObject({ directoryScan: 'complete', total: 536 });
  });

  it('ignores the case of every letter, and takes the signs of a pattern as they are', async () => {
    await record(1, 'user_modified', 'user', 'Jānis Kalniņš', 'Žanete', { details: '50%_done' });
    for (const query of ['search=KALNIŅŠ', 'search=kalniņš', 'actor=žanete', 'search=%25_DONE', 'actor=anete']) expect((await page(`source=app&${query}`)).total, query).toBe(1);
    expect((await page('source=app&search=5_%25')).total).toBe(0);
  });

  it('reads the names in the log only once, also when events without a new name arrive', async () => {
    await record(3, 'object_moved', 'user', 'Bob', 'Anna', { objectDn: 'CN=Bob,OU=A,DC=example,DC=com', relatedDn: JANE });
    const timeline = dnTimeline();
    await record(2, 'login', 'system', 'Anna', 'Anna');
    await record(1, 'user_deleted', 'user', 'Jane', 'Anna', { objectDn: JANE });
    expect(dnTimeline()).toBe(timeline);
    expect(timeline.currentDn('CN=Bob,OU=A,DC=example,DC=com', { timestamp: at(9).toISOString(), id: '0' })).toBeNull();
  });

  it('finds letters whose small form is another alphabet or two characters', async () => {
    await record(1, 'user_modified', 'user', 'AL\u0130 200\u212A', 'Anna');
    for (const query of ['ali', '200k', 'AL\u0130']) expect((await page(`source=app&search=${encodeURIComponent(query)}`)).total, query).toBe(1);
  });

  it('shows the whole history under every DN that the object had, and where it is now', async () => {
    const sales = 'CN=Bob,OU=Sales,DC=example,DC=com';
    const it_ = 'CN=Bob,OU=IT,DC=example,DC=com';
    const now = 'CN=Bob,OU=IT\\#1,DC=example,DC=com';
    await record(60, 'user_created', 'user', 'Bob', 'Anna', { objectDn: sales });
    await record(50, 'user_modified', 'user', 'Bob', 'Anna', { objectDn: sales });
    // A move that was refused leads nowhere.
    await record(45, 'object_moved', 'user', 'Bob', 'Anna', { objectDn: sales, relatedDn: 'CN=Bob,OU=HR,DC=example,DC=com', success: false });
    await record(40, 'object_moved', 'user', 'Bob', 'Anna', { objectDn: sales, relatedDn: it_ });
    await record(30, 'ou_modified', 'ou', 'IT', 'Anna', { objectDn: 'OU=IT,DC=example,DC=com', relatedDn: 'OU=IT\\#1,DC=example,DC=com' });
    await record(20, 'user_disabled', 'user', 'Bob', 'Anna', { objectDn: now });
    // Somebody else gets the DN that is free now.
    await record(10, 'user_created', 'user', 'Bob', 'Anna', { objectDn: it_ });
    mocks.changes = [{ ...changed(5, 'Bob'), dn: now }];

    const history = async (dn: string) => (await page(`dn=${encodeURIComponent(dn)}`)).items as { action: string; currentDn?: string }[];
    const expected = ['user_modified', 'user_disabled', 'object_moved', 'object_moved', 'user_modified', 'user_created'];
    const items = await history(now);
    expect(items.map((event) => event.action)).toEqual(expected);
    expect(items.map((event) => event.currentDn)).toEqual([undefined, undefined, now, now, now, now]);
    expect((await history(sales)).map((event) => event.action)).toEqual(expected);
    const { items: single } = await page('source=app&action=user_created');
    expect(single.map((event: { currentDn?: string }) => event.currentDn)).toEqual([undefined, now]);
  });

  it.each(['page=0', 'pageSize=5000', 'from=yesterday', 'action=1%27--', 'dn=nothing', 'from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z'])(
    'refuses %s',
    async (query) => {
      expect((await list(request(`/api/audit?${query}`))).status).toBe(400);
    }
  );

  it('is refused for a role without access to the log', async () => {
    mocks.role = 'read_only';
    expect((await list(request('/api/audit?page=1'))).status).toBe(403);
    expect((await one(request('/api/audit/1'), { params: Promise.resolve({ id: '1' }) })).status).toBe(403);
    expect((await recordExport(request('/api/audit/exports', { list: 'users', count: 1 }))).status).toBe(403);
  });
});

it('returns one event by its number, and 404 for any other', async () => {
  const id = await record(1, 'user_modified', 'user', 'Jane', 'Anna', { changes: { title: { old: 'a', new: 'b' } }, reason: 'Ticket 7' });
  const get = (value: string) => one(request(`/api/audit/${value}`), { params: Promise.resolve({ id: value }) });
  expect(await (await get(id)).json()).toMatchObject({ objectName: 'Jane', reason: 'Ticket 7', changes: { title: { old: 'a', new: 'b' } } });
  for (const other of ['999999', `ad-${id}`, `${id} OR 1=1`]) expect((await get(other)).status).toBe(404);
});

it('records an export with the person, the list and its filters', async () => {
  const send = async (body: object) => (await recordExport(request('/api/audit/exports', body))).status;
  expect(await send({ list: 'users', count: 44, filter: 'Status: Disabled' })).toBe(200);
  expect(await send({ list: 'members', count: 3, groupDn: SALES })).toBe(200);
  expect(await send({ list: 'members', count: 3 })).toBe(400);
  expect(await send({ list: 'everything', count: 3 })).toBe(400);

  const { items } = await page('source=app&action=export');
  expect(items.map((e: { details: string; performedBy: string }) => [e.performedBy, e.details]).sort()).toEqual([
    ['anna (Anna)', 'Exported 3 members of Sales'],
    ['anna (Anna)', 'Exported 44 users (Status: Disabled)'],
  ]);
});
