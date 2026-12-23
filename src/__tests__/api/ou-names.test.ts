import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const services = vi.hoisted(() => ({ createOU: vi.fn(), listOUs: vi.fn(), renameOU: vi.fn() }));

vi.mock('@/lib/services', () => services);
vi.mock('@/lib/services/ou.service', () => services);
vi.mock('@/lib/services/audit.service', () => ({ logAuditEvent: vi.fn(), auditActor: vi.fn() }));
vi.mock('@/lib/services/auth.service', () => ({
  validateSession: async () => ({ dn: 'CN=x', samAccountName: 'x', displayName: 'X', role: 'admin' }),
  extractTokenFromCookieValue: (value: string) => value,
}));
vi.mock('@/lib/ldap/client', () => ({
  getLDAPConfig: vi.fn(),
  withLdap: async () => ({ searchEntries: [{ dn: 'OU=Staff,DC=example,DC=com', ou: 'Staff' }] }),
}));
vi.mock('@/lib/utils/csrf', () => ({ withCSRFValidation: (handler: unknown) => handler }));
vi.mock('@/lib/utils/api-protection', () => ({ withRateLimit: (handler: unknown) => handler }));

import { POST as create } from '@/app/api/ous/route';
import { POST as rename } from '@/app/api/ous/[id]/rename/route';

const parentDn = 'OU=Staff,DC=example,DC=com';
const post = (body: unknown) =>
  new NextRequest('https://ad.example.com/api/ous', {
    method: 'POST',
    headers: { cookie: '__Host-ad-manager-session=token' },
    body: JSON.stringify(body),
  });
const context = { params: Promise.resolve({ id: parentDn }) };
const createOu = create as unknown as (request: NextRequest) => Promise<Response>;

describe('OU names', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    services.createOU.mockResolvedValue({ dn: `OU=Sales,${parentDn}` });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('are trimmed on create and rename', async () => {
    expect((await createOu(post({ name: ' Sales ', parentDn }))).status).toBe(201);
    expect(services.createOU).toHaveBeenCalledWith({ name: 'Sales', parentDn });

    expect((await rename(post({ newName: ' Sales ' }), context)).status).toBe(200);
    expect(services.renameOU).toHaveBeenCalledWith(parentDn, 'Sales');
  });

  it('cannot be only spaces', async () => {
    expect((await createOu(post({ name: '  ', parentDn }))).status).toBe(400);
    expect((await rename(post({ newName: '  ' }), context)).status).toBe(400);
    expect(services.createOU).not.toHaveBeenCalled();
    expect(services.renameOU).not.toHaveBeenCalled();
  });
});
