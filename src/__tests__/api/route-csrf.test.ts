// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const admin = { dn: 'CN=Admin,DC=example,DC=com', samAccountName: 'admin', displayName: 'Admin', email: '', role: 'admin', permissions: [] };

vi.mock('@/lib/services/auth.service', async (original) => ({
  ...(await original<object>()),
  validateSession: vi.fn(async () => admin),
}));

/** They work without a session, so there is no token to check. The proxy refuses requests from other sites. */
const WITHOUT_CSRF = [
  '/api/auth/login',
  '/api/auth/webauthn/authenticate/options',
  '/api/auth/webauthn/authenticate/verify',
  '/api/security/csp-report',
  '/api/setup',
  '/api/setup/validate',
];
/** Signs out even when the token does not match, and reports the mismatch. */
const LOGOUT = '/api/auth/logout';

const modules = import.meta.glob<Record<string, unknown>>('../../app/api/**/route.ts');
const handlers = (
  await Promise.all(
    Object.entries(modules).map(async ([file, load]) => {
      const path = file.replace('../../app', '').replace('/route.ts', '');
      const route = await load();
      return ['POST', 'PUT', 'PATCH', 'DELETE'].filter((method) => route[method]).map((method) => ({ path, method, handler: route[method] }));
    }),
  )
)
  .flat()
  .filter(({ path }) => !WITHOUT_CSRF.includes(path) && path !== LOGOUT);

describe('a signed-in administrator without a CSRF token', () => {
  it('covers the changing routes', () => expect(handlers.length).toBeGreaterThan(25));

  it.each(handlers)('is refused by $method $path', async ({ path, method, handler }) => {
    const request = new NextRequest(`https://ad.example.com${path}`, {
      method,
      headers: { cookie: '__Host-ad-manager-session=valid', 'content-type': 'application/json' },
      body: '{}',
    });
    const respond = handler as (req: NextRequest, ctx: unknown) => Promise<Response>;
    const response = await respond(request, { params: Promise.resolve({ id: 'CN=x,DC=example,DC=com' }) });
    expect(response.status).toBe(403);
    expect(JSON.stringify(await response.json())).toMatch(/csrf/i);
  });
});
