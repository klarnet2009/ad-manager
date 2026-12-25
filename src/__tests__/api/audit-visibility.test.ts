import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { DnTimeline } from '@/lib/services/object-history';

const mocks = vi.hoisted(() => ({
  role: 'admin',
  getAuditLogs: vi.fn(),
  readAuditLogs: vi.fn(),
  auditedDns: [] as string[],
  search: vi.fn(),
}));

vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => ({ dn: 'CN=x,DC=example,DC=com', samAccountName: 'x', displayName: 'X', role: mocks.role }),
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/services', () => ({
  countUsers: async () => 1,
  countGroups: async () => 1,
  countComputers: async () => 1,
  getAuditLogs: mocks.getAuditLogs,
  getGPOById: async () => ({ id: '{1}', dn: 'CN={1},CN=Policies,CN=System,DC=example,DC=com', cn: '{1}', displayName: 'Baseline' }),
}));
vi.mock('@/lib/services/ou.service', () => ({ listOUs: async () => [] }));
vi.mock('@/lib/services/audit.service', () => ({
  getAuditLogs: mocks.getAuditLogs,
  readAuditLogs: (filter: unknown) => mocks.readAuditLogs(filter),
  withCurrentDns: (entries: unknown) => entries,
  dnTimeline: () => new DnTimeline([]),
  logAuditEvent: vi.fn(),
}));
vi.mock('@/lib/db/sqlite', () => ({ auditedDnsBetween: () => mocks.auditedDns.map((dn) => ({ dn, id: '7', timestamp: RESET.timestamp })) }));
vi.mock('@/lib/ldap', () => ({
  getLDAPConfig: () => ({ searchBase: 'DC=example,DC=com' }),
  getCachedList: (_key: string, load: () => unknown) => load(),
  withLdap: async (operation: (client: unknown) => unknown) => operation({ search: mocks.search }),
}));

const JANE = 'CN=Jane,OU=Staff,DC=example,DC=com';
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const RESET = {
  id: '7',
  timestamp: minutesAgo(1).toISOString(),
  action: 'user_password_reset',
  objectType: 'user',
  objectDn: JANE,
  objectName: 'Jane',
  performedBy: 'Helpdesk',
  severity: 'warning',
  success: true,
};

const get = (path: string) =>
  new NextRequest(`https://ad.example.com${path}`, { headers: { cookie: '__Host-ad-manager-session=token' } });

beforeEach(() => {
  mocks.role = 'admin';
  mocks.getAuditLogs.mockReset().mockResolvedValue({ items: [RESET], total: 1 });
  mocks.readAuditLogs.mockReset().mockReturnValue([RESET]);
  mocks.auditedDns = [];
  mocks.search.mockReset().mockResolvedValue({ searchEntries: [] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('GET /api/audit', () => {
  it('returns the events of this app, and directory changes as separate rows without a guessed actor', async () => {
    const changed = minutesAgo(5).toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.0Z';
    mocks.search.mockResolvedValue({
      searchEntries: [
        { dn: JANE, cn: 'Jane', objectClass: ['top', 'user'], whenCreated: '20200101000000.0Z', whenChanged: changed, uSNChanged: '7' },
      ],
    });
    const { GET } = await import('@/app/api/audit/route');

    const response = await GET(get('/api/audit?days=7'));
    const rows = await response.json();
    expect(response.headers.get('X-Directory-Scan')).toBeNull();

    expect(rows.map((row: { id: string; performedBy: string }) => [row.id, row.performedBy])).toEqual([
      ['7', 'Helpdesk'],
      ['ad-7', 'Active Directory'],
    ]);
    const { startDate } = mocks.readAuditLogs.mock.calls[0][0];
    expect(Math.round((Date.now() - startDate.getTime()) / 86_400_000)).toBe(7);
  });

  it('hides a directory change that an event of this app already describes', async () => {
    mocks.auditedDns = [JANE.toLowerCase()];
    mocks.search.mockResolvedValue({
      searchEntries: [{ dn: JANE, cn: 'Jane', objectClass: 'user', whenCreated: '20200101000000.0Z', whenChanged: '20261222100000.0Z', uSNChanged: '7' }],
    });
    const { GET } = await import('@/app/api/audit/route');
    expect(await (await GET(get('/api/audit?days=7'))).json()).toEqual([RESET]);
  });

  it('still returns the events of this app when the directory cannot be read', async () => {
    mocks.search.mockRejectedValue(new Error('timeout'));
    const { GET } = await import('@/app/api/audit/route');

    const response = await GET(get('/api/audit'));
    expect(await response.json()).toEqual([RESET]);
    expect(response.headers.get('X-Directory-Scan')).toBe('failed');
  });
});

describe('audit data outside the audit page', () => {
  it('is left out of the dashboard for a role that may not view audit logs', async () => {
    const { GET } = await import('@/app/api/dashboard/stats/route');
    expect((await (await GET(get('/api/dashboard/stats'))).json()).recentActivity).toHaveLength(1);

    mocks.role = 'read_only';
    mocks.getAuditLogs.mockClear();
    const stats = await (await GET(get('/api/dashboard/stats'))).json();
    expect(stats).toMatchObject({ totalUsers: 1, recentActivity: [], securityAlerts: [], securityAlertCount: null });
    expect(mocks.getAuditLogs).not.toHaveBeenCalled();
  });

  it('shows only the changes of this policy when another one has the same name', async () => {
    const row = (id: string, objectName: string, objectDn?: string) => ({ ...RESET, id, objectType: 'gpo', objectName, objectDn });
    mocks.getAuditLogs.mockResolvedValue({
      items: [
        row('own', 'Baseline', 'CN={1},CN=Policies,CN=System,DC=example,DC=com'),
        row('other', 'Baseline', 'CN={2},CN=Policies,CN=System,DC=example,DC=com'),
        row('own failed', '{1}'),
        row('other failed', '{2}'),
      ],
    });
    const { GET } = await import('@/app/api/gpo/[id]/history/route');

    const response = await GET(get('/api/gpo/1/history'), { params: Promise.resolve({ id: '{1}' }) });
    expect((await response.json()).data.map((entry: { id: string }) => entry.id)).toEqual(['own', 'own failed']);
  });

  it('is refused in the policy history for a role that may not view audit logs', async () => {
    const { GET } = await import('@/app/api/gpo/[id]/history/route');
    const context = { params: Promise.resolve({ id: '{1}' }) };
    expect((await GET(get('/api/gpo/1/history'), context)).status).toBe(200);

    mocks.role = 'read_only';
    expect((await GET(get('/api/gpo/1/history'), context)).status).toBe(403);
  });
});

it('shows the version to every role, and the connection only to administrators', async () => {
  const { GET } = await import('@/app/api/setup/validate/route');
  for (const role of ['operator', 'read_only']) {
    mocks.role = role;
    const answer = await (await GET(get('/api/setup/validate'))).json();
    expect(Object.keys(answer).sort()).toEqual(['appName', 'buildDate', 'version']);
  }
  mocks.role = 'admin';
  vi.stubEnv('OPERATOR_GROUPS', 'CN=Help,OU=Groups,DC=example,DC=test;S-1-5-21-1-2-3-1108');
  const config = await (await GET(get('/api/setup/validate'))).json();
  expect(config).toHaveProperty('ldapBindDN');
  expect(config.roleGroups).toEqual({
    signIn: ['Domain Admins', 'Enterprise Admins'],
    admin: ['Domain Admins', 'Enterprise Admins'],
    operator: ['CN=Help,OU=Groups,DC=example,DC=test', 'S-1-5-21-1-2-3-1108'],
  });
  vi.unstubAllEnvs();
});
