import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const ldap = vi.hoisted(() => ({ linkSearch: vi.fn() }));
const GUID = '{31B2F340-016D-11D2-945F-00C04FB984F9}';
const POLICY = { dn: `CN=${GUID},CN=Policies,CN=System,DC=example,DC=com`, cn: GUID, displayName: 'Baseline' };

vi.mock('@/lib/ldap', async (importOriginal) => {
  const search = async (_base: string, options: { filter?: string }) =>
    options.filter === '(gPLink=*)' ? ldap.linkSearch() : { searchEntries: [POLICY] };
  const withLdap = async (operation: (client: unknown) => unknown) => operation({ search });
  return {
    ...(await importOriginal<typeof import('@/lib/ldap')>()),
    withLdap,
  };
});
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => ({ dn: 'CN=x', samAccountName: 'x', displayName: 'X', role: 'admin' }),
  extractTokenFromCookieValue: (value: string) => value,
}));

import { ldapCache } from '@/lib/cache/memory-cache';
import { GET as list } from '@/app/api/gpo/route';
import { GET as detail } from '@/app/api/gpo/[id]/route';
import { GET as byOu } from '@/app/api/ous/gpo-overview/route';

const get = (path: string) =>
  new NextRequest(`https://ad.example.com${path}`, { headers: { cookie: '__Host-ad-manager-session=token' } });
const context = { params: Promise.resolve({ id: GUID }) };

beforeEach(() => {
  ldapCache.clear();
  ldap.linkSearch.mockReset().mockResolvedValue({ searchEntries: [] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('when the search for policy links fails', () => {
  beforeEach(() => {
    ldap.linkSearch.mockRejectedValue(new Error('timeout'));
  });

  it('the list and the policy report the links as unknown', async () => {
    expect((await (await list(get('/api/gpo'))).json()).items).toMatchObject([{ name: 'Baseline', gpoLinks: null }]);

    const response = await detail(get(`/api/gpo/${GUID}`), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ name: 'Baseline', gpoLinks: null });
  });

  it('the overview by OU fails instead of being empty', async () => {
    const response = await byOu(get('/api/ous/gpo-overview'));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false, code: 'directory_unavailable' });
  });
});

it('reports a policy without links as not linked', async () => {
  expect((await (await list(get('/api/gpo'))).json()).items[0].gpoLinks).toEqual([]);
  expect((await (await detail(get(`/api/gpo/${GUID}`), context)).json()).gpoLinks).toEqual([]);
});
