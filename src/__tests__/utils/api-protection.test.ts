// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignJWT } from 'jose';
import { NextRequest, NextResponse } from 'next/server';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-api-protection`;
  process.env.NEXTAUTH_SECRET = 'a-test-value-that-is-longer-than-32-characters';
});

import db from '@/lib/db/sqlite';
import { withRateLimit } from '@/lib/utils/api-protection';
import { requestContext, withRequestContext } from '@/lib/utils/request-context';

const token = (sid: string, secret = process.env.NEXTAUTH_SECRET!) =>
  new SignJWT({ objectSid: sid }).setProtectedHeader({ alg: 'HS256' }).setIssuer('ad-manager').setSubject(sid)
    .setIssuedAt().setExpirationTime('1h').sign(new TextEncoder().encode(secret));
const request = (cookie?: string) =>
  new NextRequest('https://ad.example.com/api/users/jane@example.com', {
    headers: { 'x-request-id': 'id-1', ...(cookie ? { cookie: `__Host-ad-manager-session=${cookie}` } : {}) },
  });
const lines = () => [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.warn).mock.calls].map(([line]) => String(line));

beforeEach(() => {
  db.prepare('DELETE FROM rate_limit_windows').run();
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('withRateLimit', () => {
  const handler = withRateLimit(async () => NextResponse.json({ ok: true }), 'mutation');
  const send = async (cookie: string | undefined, times: number) => {
    let last: Response = await handler(request(cookie));
    for (let i = 1; i < times; i++) last = await handler(request(cookie));
    return last;
  };

  it('counts each signed-in account alone, also behind one address', async () => {
    const [alice, bob] = [await token('S-1-5-21-1'), await token('S-1-5-21-2')];
    expect((await send(alice, 120)).status).toBe(200);
    const blocked = await send(alice, 1);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'rate_limited', requestId: 'id-1' });
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(blocked.headers.get('X-RateLimit-Limit')).toBe('120');
    expect((await send(bob, 1)).status).toBe(200);
  });

  it('counts requests without a genuine session by address, so a forged one brings no new limit', async () => {
    for (let i = 0; i < 49; i++) await handler(request(await token(`S-1-5-21-${i}`, 'another-value-that-is-longer-than-32-chars')));
    expect((await send(undefined, 1)).status).toBe(200);
    expect((await send('forged', 1)).status).toBe(429);
  });
});

describe('withRequestContext', () => {
  it('logs the status, the person and the time that the handler took', async () => {
    vi.stubEnv('SLOW_REQUEST_MS', '30');
    await withRequestContext(async () => {
      requestContext.getStore()!.performedBy = 'o.operator (Eve\n[AUDIT] forged)';
      await new Promise((resolve) => setTimeout(resolve, 45));
      return NextResponse.json({});
    })(request());

    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatch(/^\[API\]\[SLOW\] GET \/api\/users\/\[email\] 200 — \d{2,}ms — req=id-1 — user="o\.operator \(Eve\\n/);
    expect(Number(/(\d+)ms/.exec(lines()[0])![1])).toBeGreaterThanOrEqual(40);
  });

  it('completes an error answer, and keeps a code and cookies that the route set', async () => {
    const answer = async (body: unknown, status: number) => {
      const response = await withRequestContext(async () => {
        const result = NextResponse.json(body, { status });
        result.cookies.set('a', '1');
        result.cookies.set('b', '2');
        return result;
      })(request());
      expect(response.headers.getSetCookie()).toHaveLength(2);
      return response.json();
    };
    expect(await answer({ error: 'x' }, 404)).toEqual({ error: 'x', code: 'not_found', requestId: 'id-1' });
    expect(await answer({ error: 'x', code: 'passkey_outdated' }, 401)).toMatchObject({ code: 'passkey_outdated' });
    expect(await answer({ error: 'x' }, 500)).toMatchObject({ code: 'server_error' });
    expect(await answer({ ok: true }, 200)).toEqual({ ok: true });
  });
});
