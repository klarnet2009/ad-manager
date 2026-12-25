// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-sign-in-address`;
  process.env.NEXTAUTH_SECRET = 'a-test-value-that-is-longer-than-32-characters';
  process.env.LDAP_URL = 'ldaps://dc1.example.com:636';
  process.env.LDAP_BIND_DN = 'svc@example.com';
  process.env.LDAP_BIND_PASSWORD = 'bind-value';
  process.env.ALLOWED_LOGIN_GROUPS = 'CN=Staff,DC=example,DC=com';
});

const directory = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('@/lib/ldap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ldap')>()),
  verifyCredentials: async (_dn: string, password: string) => password === 'right',
  withLdap: async (operation: (client: unknown) => unknown) => operation(directory),
}));
vi.mock('@simplewebauthn/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@simplewebauthn/server')>()),
  verifyAuthenticationResponse: async () => ({ verified: true, authenticationInfo: { newCounter: 1 } }),
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ set: () => {} }) }));

import { getRateLimitInfo } from '@/lib/utils/rate-limiter';
import db, { saveChallenge, savePasskey } from '@/lib/db/sqlite';
import { peerAddressHeader } from '@/lib/utils/ip-allowlist';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { POST as verifyPasskey } from '@/app/api/auth/webauthn/authenticate/verify/route';

const CLIENT = '192.0.2.44';
const SID = 'S-1-5-21-1-2-3-1104';
const objectSid = Buffer.from('010500000000000515000000010000000200000003000000' + '50040000', 'hex');
const alice = {
  dn: 'CN=Alice,DC=example,DC=com', sAMAccountName: 'alice', cn: 'Alice', objectSid,
  memberOf: 'CN=Staff,DC=example,DC=com', userAccountControl: '512', pwdLastSet: '133000000000000000',
};

const post = (path: string, body?: unknown, cookie = '') =>
  new NextRequest(`https://ad.example.com${path}`, {
    method: 'POST',
    headers: { [peerAddressHeader()]: CLIENT, cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const signIn = (password: string) => login(post('/api/auth/login', { username: 'alice', password }));
const passkeySignIn = () => {
  saveChallenge('auth_s', 'challenge', undefined, CLIENT, 'required');
  return verifyPasskey(post('/api/auth/webauthn/authenticate/verify', { response: { id: 'key' }, sessionId: 's' }));
};
const records = () => db.prepare('SELECT action, ipAddress FROM audit_log ORDER BY id').all();

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  for (const table of ['audit_log', 'passkeys', 'rate_limit_attempts']) db.prepare(`DELETE FROM ${table}`).run();
  directory.search.mockReset().mockResolvedValue({ searchEntries: [alice] });
  savePasskey({
    id: 'key', userId: 'alice', accountSid: SID, webAuthnUserId: 'aa', credentialPublicKey: new Uint8Array([1]), counter: 0,
    transports: null, credentialDeviceType: 'singleDevice', credentialBackedUp: 0, aaguid: null, providerName: 'Key',
  });
});

it('records the client address of a password sign-in, a refused one and the sign-out', async () => {
  expect((await signIn('wrong')).status).toBe(401);
  const signedIn = await signIn('right');
  expect(signedIn.status).toBe(200);
  const cookie = signedIn.headers.getSetCookie()[0].split(';')[0];
  await logout(post('/api/auth/logout', undefined, cookie));

  expect(records()).toEqual([
    { action: 'login_failed', ipAddress: CLIENT },
    { action: 'login', ipAddress: CLIENT },
    { action: 'logout', ipAddress: CLIENT },
  ]);
});

it('names the same address in the event that says that the sign-in is blocked', async () => {
  for (let i = 0; i < 5; i++) await signIn('wrong');
  const [blocked] = db.prepare("SELECT ipAddress, details FROM audit_log WHERE action = 'account_locked'").all() as { ipAddress: string; details: string }[];
  expect(blocked.ipAddress).toBe(CLIENT);
  expect(blocked.details).toContain(CLIENT);
});

it('finds the sign-out in the history of the person', async () => {
  const cookie = (await signIn('right')).headers.getSetCookie()[0].split(';')[0];
  await logout(post('/api/auth/logout', undefined, cookie));
  expect(db.prepare("SELECT objectDn, objectType FROM audit_log WHERE action = 'logout'").all()).toEqual([{ objectDn: alice.dn, objectType: 'system' }]);
});

it('records the client address of a passkey sign-in and a refused one', async () => {
  expect((await passkeySignIn()).status).toBe(200);
  directory.search.mockResolvedValue({ searchEntries: [{ ...alice, userAccountControl: '514' }] });
  expect((await passkeySignIn()).status).toBe(401);

  expect(records()).toEqual([
    { action: 'login', ipAddress: CLIENT },
    { action: 'login_failed', ipAddress: CLIENT },
  ]);
});

it.each([3, 4])('takes back %i failures of the same account after its sign-in', async (failures) => {
  for (let i = 0; i < failures; i++) expect((await signIn('wrong')).status).toBe(401);
  const signedIn = await signIn('right');
  expect(signedIn.status).toBe(200);
  expect(Object.keys(await signedIn.json()).sort()).toEqual(['expiresAt', 'user']);
  expect(getRateLimitInfo(CLIENT)).toEqual({ attempts: 0, lockoutCount: 0, lockedUntil: null });
});

it('names the person by logon name and DN in the sign-in and sign-out records', async () => {
  directory.search.mockResolvedValue({ searchEntries: [{ ...alice, displayName: 'Active Directory' }] });
  const cookie = (await signIn('right')).headers.getSetCookie()[0].split(';')[0];
  await logout(post('/api/auth/logout', undefined, cookie));
  await passkeySignIn();
  const rows = db.prepare('SELECT objectName, performedBy, performedByDn FROM audit_log').all();
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    expect(row).toEqual({
      objectName: 'alice (Active Directory)', performedBy: 'alice (Active Directory)', performedByDn: alice.dn,
    });
  }
});
