import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  validateSession: vi.fn(),
  readSession: vi.fn(),
  resolveDNs: vi.fn(async () => []),
  setAppSettings: vi.fn(),
}));
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: mocks.validateSession,
  readSession: mocks.readSession,
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/services/search.service', () => ({ resolveDNs: mocks.resolveDNs }));
vi.mock('@/lib/db/sqlite', () => ({
  setAppSettings: mocks.setAppSettings,
  getAppSetting: (_key: string, preset: string) => preset,
}));
vi.mock('@/lib/services/audit.service', () => ({ logAuditEvent: vi.fn(), auditActor: () => 'alice' }));
vi.mock('@/lib/utils/csrf', () => ({ withCSRFValidation: (handler: unknown) => handler }));
vi.mock('@/lib/utils/api-protection', () => ({ withRateLimit: (handler: unknown) => handler }));

import { POST as resolveUsers } from '@/app/api/users/resolve/route';
import { POST as savePolicy } from '@/app/api/domains/local-password-policy/route';

const post = (path: string, body: unknown) =>
  new NextRequest(`https://ad.example.com${path}`, {
    method: 'POST',
    headers: { cookie: '__Host-ad-manager-session=token' },
    body: JSON.stringify(body),
  });

beforeEach(() => vi.clearAllMocks());

it('resolving names is a read, so it does not look up the account again', async () => {
  mocks.validateSession.mockResolvedValue({ samAccountName: 'reader', role: 'read_only' });
  const response = await resolveUsers(post('/api/users/resolve', { dns: ['CN=Jane,DC=example,DC=com'] }));
  expect(response.status).toBe(200);
  expect(mocks.validateSession).toHaveBeenCalledWith('token', { checkAccount: false });
});

describe('POST /api/domains/local-password-policy', () => {
  const save = () => savePolicy(post('/api/domains/local-password-policy', { minLength: 14 }));
  const signedIn = (role: string, claims: object, passwordSetAt?: number) =>
    mocks.readSession.mockResolvedValue({ user: { samAccountName: 'alice', role }, claims, passwordSetAt });

  it('is refused while AD cannot confirm the administrator', async () => {
    signedIn('admin', { objectSid: 'S-1-5-21-1-2-3-1104' });
    expect((await save()).status).toBe(503);
    expect(mocks.setAppSettings).not.toHaveBeenCalled();
    expect(mocks.readSession).toHaveBeenCalledWith('token', { checkAccount: true });
  });

  it('works for a confirmed administrator, also with an unknown password age, and for the local one', async () => {
    signedIn('admin', { objectSid: 'S-1-5-21-1-2-3-1104' }, Infinity);
    expect((await save()).status).toBe(200);
    signedIn('admin', { local: true });
    expect((await save()).status).toBe(200);
    expect(mocks.setAppSettings).toHaveBeenCalledTimes(2);
  });

  it('is refused for other roles', async () => {
    signedIn('operator', { objectSid: 'S-1-5-21-1-2-3-1104' }, 1);
    expect((await save()).status).toBe(403);
  });
});
