import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { InsufficientAccessError, NoSuchObjectError } from 'ldapts';

const ldap = vi.hoisted(() => ({ search: vi.fn(), failure: null as Error | null }));
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => ({ dn: 'CN=x', samAccountName: 'x', displayName: 'X', role: 'admin' }),
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/ldap/client', async (original) => {
  const withLdap = async (operation: (client: unknown) => unknown) => {
    if (ldap.failure) throw ldap.failure;
    return operation({ search: ldap.search });
  };
  return { ...(await original<object>()), withLdap, countEntries: async () => withLdap(() => 0) };
});
vi.mock('@/lib/utils/csrf', () => ({ withCSRFValidation: (handler: unknown) => handler }));
vi.mock('@/lib/ldap/progressive-search', () => ({
  fetchProgressive: async () => {
    throw new Error('not in this test');
  },
}));

const STAFF = 'OU=Staff,DC=example,DC=com';
const modules = import.meta.glob<Record<string, unknown>>('../../app/api/**/route.ts');
async function read(path: string, { id = `CN=Jane,${STAFF}`, query = '', body }: { id?: string; query?: string; body?: object } = {}) {
  const route = await modules[`../../app/api/${path}/route.ts`]();
  const handler = route[body ? 'POST' : 'GET'] as (request: NextRequest, context: unknown) => Promise<Response>;
  const response = await handler(
    new NextRequest(`https://ad.example.com/api/${path}${query}`, {
      headers: { cookie: '__Host-ad-manager-session=token' },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    }),
    { params: Promise.resolve({ id }) }
  );
  const json = await response.json();
  return `${response.status} ${json.code}`;
}

const OBJECTS = ['users/[id]', 'groups/[id]', 'computers/[id]', 'ous/[id]'];
const LISTS = ['users', 'groups', 'computers'];

beforeEach(async () => {
  ldap.failure = null;
  ldap.search.mockReset().mockResolvedValue({ searchEntries: [] });
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  const { invalidateDirectoryCache } = await import('@/lib/ldap/list-cache');
  invalidateDirectoryCache();
  (await import('@/lib/cache/memory-cache')).ldapCache.clear();
});

it('tells what else an OU holds, so that it does not look empty', async () => {
  ldap.search.mockImplementation(async (_base: string, { filter }: { filter: string }) => ({
    searchEntries: filter.startsWith('(!(|') ? [{ dn: `CN=Fax,${STAFF}`, objectClass: ['top', 'contact'] }] : [],
  }));
  const { GET } = await modules['../../app/api/ous/contents/route.ts']();
  const response = await (GET as (request: NextRequest) => Promise<Response>)(
    new NextRequest(`https://ad.example.com/api/ous/contents?dn=${encodeURIComponent(STAFF)}`, { headers: { cookie: '__Host-ad-manager-session=token' } })
  );
  expect(await response.json()).toMatchObject({
    counts: { users: 0, groups: 0, computers: 0, ous: 0, other: 1 },
    others: [{ dn: `CN=Fax,${STAFF}`, name: 'Fax', objectClass: 'contact' }],
  });
});

describe('a failed read', () => {
  it.each(OBJECTS)('of one object in %s has a status that says why', async (path) => {
    expect(await read(path)).toBe('404 not_found');
    ldap.search.mockRejectedValue(new NoSuchObjectError());
    expect(await read(path)).toBe('404 not_found');
    expect(await read(path, { id: 'CN=broken,' })).toBe('400 invalid');
    expect(await read(path, { id: 'CN=x,CN=Configuration,DC=example,DC=com' })).toBe('403 forbidden');
    ldap.search.mockRejectedValue(new InsufficientAccessError());
    expect(await read(path)).toBe('500 server_error');
  });

  it.each([
    Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:636'), { code: 'ECONNREFUSED' }),
    Object.assign(new Error('LDAP operation exceeded total deadline of 15000ms'), { name: 'TotalDeadlineExceededError' }),
    new Error('LDAP operation timed out after 10000ms'),
    new Error('Failed to establish LDAP connection'),
  ])('is 503 when the directory does not answer: %s', async (failure) => {
    ldap.failure = failure;
    for (const path of [...OBJECTS, ...LISTS, 'users/expiring', 'groups/[id]/members', 'ous', 'gpo', 'ous/gpo-overview', 'dashboard/stats']) {
      expect(await read(path), path).toBe('503 directory_unavailable');
    }
    expect(await read('ous/contents', { query: `?dn=${encodeURIComponent(STAFF)}` })).toBe('503 directory_unavailable');
    expect(await read('gpo/[id]', { id: '{31B2F340-016D-11D2-945F-00C04FB984F9}' })).toBe('503 directory_unavailable');
    // Names that cannot be read must not look like objects without a name.
    expect(await read('users/resolve', { body: { dns: [`CN=Jane,${STAFF}`] } })).toBe('503 directory_unavailable');
  });

  it.each([...LISTS, 'users/expiring'])('of the list %s is 400 only for a bad question', async (path) => {
    expect(await read(path, { query: '?pageSize=0' })).toBe('400 invalid');
    ldap.search.mockRejectedValue(new InsufficientAccessError());
    expect(await read(path)).toBe('500 server_error');
  });

  it('is 400 for an unknown state or scope', async () => {
    expect(await read('users', { query: '?status=sleeping' })).toBe('400 invalid');
    expect(await read('groups', { query: '?groupScope=galaxy' })).toBe('400 invalid');
  });
});
