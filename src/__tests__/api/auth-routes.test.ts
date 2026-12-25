// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-auth-routes`;
  process.env.NEXTAUTH_SECRET = 'a-test-value-that-is-longer-than-32-characters';
});

vi.mock('@/lib/services/auth.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/services/auth.service')>()),
  authenticate: vi.fn(),
  authenticateWithoutPassword: vi.fn(),
  readSession: vi.fn(),
  refreshSession: vi.fn(),
  validateSession: vi.fn(),
  logout: vi.fn(),
}));
vi.mock('@simplewebauthn/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@simplewebauthn/server')>()),
  verifyAuthenticationResponse: vi.fn(),
}));

import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import db, { getPasskeyById, saveChallenge, savePasskey } from '@/lib/db/sqlite';
import * as auth from '@/lib/services/auth.service';
import { AuthError } from '@/lib/utils/auth-utils';
import { generateCSRFToken } from '@/lib/utils/csrf';
import { Role } from '@/lib/types/api';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { GET as readSessionRoute, POST as refresh } from '@/app/api/auth/session/route';
import { GET as listPasskeys } from '@/app/api/auth/webauthn/passkeys/route';
import { PATCH as renamePasskey } from '@/app/api/auth/webauthn/passkeys/[id]/route';
import { POST as registerOptions } from '@/app/api/auth/webauthn/register/options/route';
import { POST as verifyRegistration } from '@/app/api/auth/webauthn/register/verify/route';
import { POST as verifyPasskey } from '@/app/api/auth/webauthn/authenticate/verify/route';

const SESSION_COOKIE = '__Host-ad-manager-session';
const CSRF_COOKIE = '__Host-csrf-token';
const ALICE_SID = 'S-1-5-21-1-2-3-1104';
const alice = {
  dn: 'CN=Alice,DC=example,DC=com', samAccountName: 'alice', displayName: 'Alice', email: '', role: Role.ADMIN, permissions: [],
};

function request(path: string, method: string, body?: unknown, csrf = true): NextRequest {
  const token = generateCSRFToken();
  return new NextRequest(`https://ad.example.com${path}`, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=token; ${CSRF_COOKIE}=${token}`,
      ...(csrf ? { 'x-csrf-token': token } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const SIGNED_IN = Date.UTC(2026, 5, 1, 13) / 1000;

/** `createdAt` in the form that SQLite stores: UTC without a zone. */
function passkey(id: string, userId: string, accountSid: string | null, createdAt?: string) {
  savePasskey({
    id, userId, accountSid, webAuthnUserId: 'aa', credentialPublicKey: new Uint8Array([1]), counter: 0, transports: null,
    credentialDeviceType: 'singleDevice', credentialBackedUp: 0, aaguid: null, providerName: 'Old name',
  });
  if (createdAt) db.prepare('UPDATE passkeys SET createdAt = ? WHERE id = ?').run(createdAt, id);
}

const signedInAs = (claims: Record<string, unknown>, passwordSetAt: number | undefined = 0) =>
  vi.mocked(auth.readSession).mockResolvedValue({ user: alice, claims: { auth_time: SIGNED_IN, ...claims }, passwordSetAt });

beforeEach(() => {
  vi.resetAllMocks();
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  for (const table of ['passkeys', 'rate_limit_attempts', 'rate_limit_windows']) db.prepare(`DELETE FROM ${table}`).run();
});

describe('POST /api/auth/login', () => {
  const credentials = { username: 'alice', password: 'wrong' };
  const attempt = (body: unknown = credentials) => login(request('/api/auth/login', 'POST', body));

  it('checks at most five of many simultaneous requests from one address', async () => {
    vi.mocked(auth.authenticate).mockRejectedValue(new AuthError('invalid'));
    const statuses = (await Promise.all(Array.from({ length: 12 }, () => attempt()))).map((r) => r.status);
    expect(auth.authenticate).toHaveBeenCalledTimes(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(7);
  });

  it('does not lock the address during a directory outage, and keeps earlier failures', async () => {
    vi.mocked(auth.authenticate).mockRejectedValue(new AuthError('invalid'));
    for (let i = 0; i < 4; i++) await attempt();
    vi.mocked(auth.authenticate).mockRejectedValue(new AuthError('unavailable'));
    for (let i = 0; i < 8; i++) expect((await attempt()).status).toBe(503);
    vi.mocked(auth.authenticate).mockRejectedValue(new AuthError('invalid'));
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(429);
  });

  it('keeps the failures for other accounts after a sign-in', async () => {
    vi.mocked(auth.authenticate).mockRejectedValue(new AuthError('invalid'));
    for (let i = 0; i < 4; i++) await attempt({ username: `user${i}`, password: 'wrong' });
    vi.mocked(auth.authenticate).mockResolvedValueOnce({ user: alice, token: 't', expiresAt: new Date() });
    expect((await attempt()).status).toBe(200);
    expect((await attempt({ username: 'user5', password: 'wrong' })).status).toBe(401);
    expect((await attempt()).status).toBe(429);
  });

  it('logs a long error without delay', async () => {
    vi.mocked(auth.authenticate).mockRejectedValue(new Error(`${'a'.repeat(50_000)} jane@example.com`));
    const start = performance.now();
    await attempt();
    expect(performance.now() - start).toBeLessThan(500);
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toMatch(/a \[email\]$/);
  });

  it('tells how long a locked account has to wait', async () => {
    vi.mocked(auth.authenticate).mockRejectedValue(new AuthError('locked', { retryAfterSeconds: 90 }));
    const response = await attempt();
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('90');
  });

  it.each([
    ['an object as username', { username: { $ne: '' }, password: 'x' }],
    ['a line break in the username', { username: 'a\n[AUTH] forged', password: 'x' }],
    ['a very long password', { username: 'a', password: 'x'.repeat(513) }],
    ['no object', null],
  ])('rejects %s without counting an attempt', async (_name, body) => {
    for (let i = 0; i < 6; i++) expect((await attempt(body)).status).toBe(400);
    expect(auth.authenticate).not.toHaveBeenCalled();
  });
});

it('says that a name is too long, not that it is missing', async () => {
  const refused = async (body: unknown) => (await (await login(request('/api/auth/login', 'POST', body))).json()).error;
  expect(await refused({ username: 'x'.repeat(3000), password: 'x' })).toMatch(/too long/);
  expect(await refused({ username: 'x', password: '' })).toBe('Username and password are required');
});

describe('session route', () => {
  it('reports the real end of the session', async () => {
    signedInAs({ exp: 1_900_000_000 });
    const body = await (await readSessionRoute(request('/api/auth/session', 'GET'))).json();
    expect(body.expiresAt).toBe(new Date(1_900_000_000_000).toISOString());
  });

  it('extends a session only with a CSRF token', async () => {
    expect((await refresh(request('/api/auth/session', 'POST', undefined, false))).status).toBe(403);
    expect(auth.refreshSession).not.toHaveBeenCalled();
  });

  it('answers 503 when the account cannot be checked', async () => {
    vi.mocked(auth.refreshSession).mockRejectedValue(new AuthError('unavailable'));
    expect((await refresh(request('/api/auth/session', 'POST'))).status).toBe(503);
  });
});

describe('POST /api/auth/logout', () => {
  it('revokes the token also when the CSRF token does not match, and deletes the cookies', async () => {
    // The route accepts only a value that has the form of a JWT.
    const jwt = `${btoa('{"alg":"HS256"}')}.${btoa('{"sub":"alice"}')}.x`;
    const response = await logout(new NextRequest('https://ad.example.com/api/auth/logout', {
      method: 'POST', headers: { cookie: `${SESSION_COOKIE}=${jwt}` },
    }));
    expect(auth.logout).toHaveBeenCalledWith(jwt);
    const cookies = response.headers.getSetCookie();
    for (const name of [SESSION_COOKIE, CSRF_COOKIE]) {
      const cookie = cookies.find((value) => value.startsWith(`${name}=;`));
      expect(cookie).toMatch(/Secure/i);
      expect(cookie).toMatch(/Max-Age=0/i);
      expect(cookie).toMatch(/Path=\/(;|$)/i);
    }
    // It would delete the theme and the columns that the person chose for this browser.
    expect(response.headers.get('Clear-Site-Data')).toBeNull();
  });
});

describe('passkeys', () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const rename = (id: string, name: string) =>
    renamePasskey(request(`/api/auth/webauthn/passkeys/${id}`, 'PATCH', { name }), params(id));

  it('renames only a passkey of the same account, not of the same name', async () => {
    passkey('mine', 'alice', ALICE_SID);
    passkey('former-alice', 'alice', 'S-1-5-21-1-2-3-9999');
    signedInAs({ objectSid: ALICE_SID });
    expect((await rename('mine', 'Work laptop')).status).toBe(200);
    expect(getPasskeyById('mine')?.providerName).toBe('Work laptop');
    expect((await rename('former-alice', 'x')).status).toBe(404);
    expect(getPasskeyById('former-alice')?.providerName).toBe('Old name');
    const { passkeys } = await (await listPasskeys(request('/api/auth/webauthn/passkeys', 'GET'))).json();
    expect(passkeys.map((p: { id: string }) => p.id)).toEqual(['mine']);
  });

  it('need a name that can be seen', async () => {
    passkey('mine', 'alice', ALICE_SID);
    signedInAs({ objectSid: ALICE_SID });
    expect((await rename('mine', '   ')).status).toBe(400);
    expect(getPasskeyById('mine')?.providerName).toBe('Old name');
    expect((await rename('mine', ' Phone ')).status).toBe(200);
    expect(getPasskeyById('mine')?.providerName).toBe('Phone');
  });

  it('tell in the list when they were registered, and which ones ended with a password change', async () => {
    passkey('before', 'alice', ALICE_SID, '2026-06-01 11:59:59');
    passkey('after', 'alice', ALICE_SID, '2026-06-01 12:00:01');
    passkey('legacy', 'alice', null, '2026-06-01 12:00:01');
    const list = async () => {
      const { passkeys } = await (await listPasskeys(request('/api/auth/webauthn/passkeys', 'GET'))).json();
      return Object.fromEntries(passkeys.map((p: { id: string; outdated: boolean | null }) => [p.id, p.outdated]));
    };
    signedInAs({ objectSid: ALICE_SID }, Date.UTC(2026, 5, 1, 12));
    expect(await list()).toEqual({ before: true, after: false, legacy: true });
    const { passkeys } = await (await listPasskeys(request('/api/auth/webauthn/passkeys', 'GET'))).json();
    expect(passkeys.find((p: { id: string }) => p.id === 'after')).toMatchObject({ createdAt: '2026-06-01T12:00:01Z', lastUsedAt: null });

    // AD did not answer: unknown, not "works".
    vi.mocked(auth.readSession).mockResolvedValue({ user: alice, claims: { auth_time: SIGNED_IN, objectSid: ALICE_SID } });
    expect(await list()).toEqual({ before: null, after: null, legacy: true });
  });

  it('cannot be registered in a local administrator session', async () => {
    signedInAs({ local: true });
    expect((await registerOptions(request('/api/auth/webauthn/register/options', 'POST'))).status).toBe(403);
  });

  it('can be registered again on a device whose passkey is older than the password', async () => {
    passkey('before', 'alice', ALICE_SID, '2026-06-01 11:59:59');
    passkey('after', 'alice', ALICE_SID, '2026-06-01 12:00:01');
    signedInAs({ objectSid: ALICE_SID }, Date.UTC(2026, 5, 1, 12));
    const options = await (await registerOptions(request('/api/auth/webauthn/register/options', 'POST'))).json();
    expect(options.excludeCredentials.map((c: { id: string }) => c.id)).toEqual(['after']);
    expect(auth.readSession).toHaveBeenCalledWith('token', { checkAccount: true });
  });

  it('cannot be registered in a session from just before a password change', async () => {
    signedInAs({ objectSid: ALICE_SID }, (SIGNED_IN + 5) * 1000);
    expect((await registerOptions(request('/api/auth/webauthn/register/options', 'POST'))).status).toBe(403);
    expect((await verifyRegistration(request('/api/auth/webauthn/register/verify', 'POST', {}))).status).toBe(403);
  });

  it('cannot be registered while the password age is unknown, and the answer says what helps', async () => {
    signedInAs({ objectSid: ALICE_SID }, Infinity);
    for (const response of [
      await registerOptions(request('/api/auth/webauthn/register/options', 'POST')),
      await verifyRegistration(request('/api/auth/webauthn/register/verify', 'POST', {})),
    ]) {
      expect(response.status).toBe(403);
      expect((await response.json()).error).toMatch(/Change your AD password/);
    }
  });

  it('cannot be registered while AD cannot confirm the account', async () => {
    vi.mocked(auth.readSession).mockResolvedValue({ user: alice, claims: { objectSid: ALICE_SID } });
    expect((await registerOptions(request('/api/auth/webauthn/register/options', 'POST'))).status).toBe(503);
    expect((await verifyRegistration(request('/api/auth/webauthn/register/verify', 'POST', {}))).status).toBe(503);
  });

  it('are recorded under the logon name of the person', async () => {
    db.prepare('DELETE FROM audit_log').run();
    passkey('mine', 'alice', ALICE_SID);
    signedInAs({ objectSid: ALICE_SID });
    await rename('mine', 'Work laptop');
    expect(db.prepare('SELECT performedBy FROM audit_log').all()).toEqual([{ performedBy: 'alice (Alice)' }]);
  });

  it('are requested with user verification', async () => {
    signedInAs({ objectSid: ALICE_SID });
    const options = await (await registerOptions(request('/api/auth/webauthn/register/options', 'POST'))).json();
    expect(options.authenticatorSelection.userVerification).toBe('required');
  });

  it('sign in by the SID of their account; one without a SID does not sign in', async () => {
    passkey('mine', 'alice', ALICE_SID, '2026-06-01 12:00:00');
    passkey('legacy', 'alice', null);
    vi.mocked(verifyAuthenticationResponse).mockResolvedValue({
      verified: true, authenticationInfo: { newCounter: 1 },
    } as Awaited<ReturnType<typeof verifyAuthenticationResponse>>);
    vi.mocked(auth.authenticateWithoutPassword).mockRejectedValue(new AuthError('invalid'));
    const signIn = (id: string) => {
      saveChallenge(`auth_${id}`, 'challenge', undefined, '127.0.0.1', 'required');
      return verifyPasskey(request('/api/auth/webauthn/authenticate/verify', 'POST', { response: { id }, sessionId: id }));
    };

    expect((await signIn('legacy')).status).toBe(401);
    expect(auth.authenticateWithoutPassword).not.toHaveBeenCalled();
    expect((await signIn('mine')).status).toBe(401);
    expect(auth.authenticateWithoutPassword).toHaveBeenCalledWith(ALICE_SID, Date.UTC(2026, 5, 1, 12));
    expect(vi.mocked(verifyAuthenticationResponse).mock.calls[0][0].requireUserVerification).toBe(true);

    vi.mocked(auth.authenticateWithoutPassword).mockRejectedValue(new AuthError('outdated'));
    const outdated = await signIn('mine');
    expect(outdated.status).toBe(401);
    expect(await outdated.json()).toMatchObject({
      error: expect.stringMatching(/Sign in with your password, then register the passkey again/),
      code: 'passkey_outdated',
    });
  });
});
