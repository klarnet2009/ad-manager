import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.hoisted(() => {
  process.env.ENABLE_WINRM = 'true';
});

const powershell = vi.hoisted(() => ({ output: '' }));
vi.mock('node-powershell', () => ({
  PowerShell: class {
    invoke = async () => ({ raw: powershell.output });
    dispose = async () => {};
  },
}));
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => ({ dn: 'CN=x', samAccountName: 'x', displayName: 'X', role: 'admin' }),
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/services/audit.service', () => ({ readAuditLogs: () => [], withCurrentDns: (entries: unknown) => entries, dnTimeline: () => null }));
vi.mock('@/lib/db/sqlite', () => ({ auditedDnsBetween: () => [] }));
vi.mock('@/lib/ldap', () => ({
  getLDAPConfig: () => ({ searchBase: 'DC=example,DC=com' }),
  getCachedList: (_key: string, load: () => unknown) => load(),
  withLdap: async (operation: (client: unknown) => unknown) => operation({ search: async () => ({ searchEntries: [] }) }),
}));

import { GET as audit } from '@/app/api/audit/route';
import { GET as events } from '@/app/api/audit/events/route';

const EVENT = JSON.stringify({ EventId: 4720, TimeCreated: '2026-12-22T10:00:00Z', SubjectUserName: 'anna', TargetUserName: 'jane' });
const UNREACHABLE = 'Failed: Connecting to remote server failed';
const get = (path: string) =>
  new NextRequest(`https://ad.example.com${path}`, { headers: { cookie: '__Host-ad-manager-session=token' } });
// Only one name may reach PowerShell: Vitest gives the second of two simultaneous imports the real module.
const UNUSABLE = 'not a host';
const answer = (output: string, dcNames = 'dc1.example.com') => {
  powershell.output = output;
  vi.stubEnv('DC_NAMES', dcNames);
};

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});

describe('WinRM events in the audit log', () => {
  it.each([
    ['every controller answers', EVENT, 'dc1.example.com', 1, null],
    ['a quiet controller has no events', '[]', 'dc1.example.com', 0, null],
    ['one of two controllers cannot be read', EVENT, `dc1.example.com,${UNUSABLE}`, 1, 'failed'],
    ['no controller can be read', UNREACHABLE, 'dc1.example.com', 0, 'failed'],
  ])('when %s', async (_name, output, dcNames, rows, header) => {
    answer(output, dcNames);
    const response = await audit(get('/api/audit'));
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveLength(rows);
    expect(response.headers.get('X-Directory-Scan')).toBe(header);
  });

  it('refuses an explicit WinRM request when no controller can be read', async () => {
    answer(UNREACHABLE);
    expect((await audit(get('/api/audit?source=winrm'))).status).toBe(503);
    expect((await events(get('/api/audit/events'))).status).toBe(500);
  });

  it('counts the controllers that could not be read', async () => {
    answer(EVENT, `dc1.example.com,${UNUSABLE}`);
    expect(await (await events(get('/api/audit/events'))).json()).toMatchObject({ total: 1, dcCount: 2, failedDcCount: 1 });
  });
});
