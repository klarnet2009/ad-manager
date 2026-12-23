import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.stubEnv('NEXTAUTH_SECRET', 'route-auth-test-secret-of-at-least-32-characters');

/**
 * The proxy only checks that a session cookie exists, so each handler must verify it.
 * A new route fails here until it does, or until it is added to the public list on purpose.
 */
const PUBLIC_ROUTES = [
  '/api/auth/csrf',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/session',
  '/api/auth/webauthn/authenticate/options',
  '/api/auth/webauthn/authenticate/verify',
  '/api/health',
  '/api/security/csp-report',
  '/api/setup',
  // POST is guarded by the setup token and rejects '{}' with 400; GET is checked below.
  '/api/setup/validate',
];

const modules = import.meta.glob<Record<string, unknown>>('../../app/api/**/route.ts');
const routes = Object.entries(modules)
  .map(([file, load]) => ({ path: file.replace('../../app', '').replace('/route.ts', ''), load }))
  .filter(({ path }) => !PUBLIC_ROUTES.includes(path));

describe('every non-public route rejects a forged session cookie', () => {
  it.each(routes)('$path', async ({ path, load }) => {
    const route = await load();
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      const handler = route[method] as ((req: NextRequest, ctx: unknown) => Promise<Response>) | undefined;
      if (!handler) continue;
      const request = new NextRequest(`https://ad.example.com${path}`, {
        method,
        headers: { cookie: '__Host-ad-manager-session=forged' },
        ...(method === 'GET' ? {} : { body: '{}' }),
      });
      const response = await handler(request, { params: Promise.resolve({ id: 'CN=x,DC=example,DC=com' }) });
      // Not 404: a handler that failed on the missing directory would pass as protected.
      expect([401, 403], `${method} ${path}`).toContain(response.status);
    }
  });
});

it('hides the saved configuration from a forged session', async () => {
  const { GET } = await import('@/app/api/setup/validate/route');
  const request = new NextRequest('https://ad.example.com/api/setup/validate', {
    headers: { cookie: '__Host-ad-manager-session=forged' },
  });
  expect((await GET(request)).status).toBe(404);
});
