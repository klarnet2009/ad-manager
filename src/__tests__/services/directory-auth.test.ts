// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeJwt } from 'jose';
import { NextRequest } from 'next/server';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-directory-auth`;
  process.env.NEXTAUTH_SECRET = 'a-test-value-that-is-longer-than-32-characters';
});

type Entry = Record<string, unknown> & { dn: string };
const ad = vi.hoisted(() => ({
  down: false,
  users: [] as Entry[],
  groups: [] as Array<{ dn: string; cn: string; sid: string }>,
  password: 'Correct-Horse1',
  deadlines: [] as Array<number | undefined>,
}));

vi.mock('@/lib/ldap', () => ({
  escapeLDAPFilter: (value: string) => value,
  verifyCredentials: vi.fn(async (_dn: string, password: string) => password === ad.password),
  withLdap: async (operation: (client: unknown) => Promise<unknown>, options?: { totalDeadlineMs?: number }) => {
    ad.deadlines.push(options?.totalDeadlineMs);
    if (ad.down) throw new Error('connect ECONNREFUSED');
    return operation({
      search: async (_base: string, { filter }: { filter: string }) => {
        const value = (name: string) => new RegExp(`\\(${name}=([^)]*)\\)`).exec(filter)?.[1].toLowerCase();
        const values = (name: string) =>
          [...filter.matchAll(new RegExp(`\\(${name}=([^)]*)\\)`, 'g'))].map((match) => match[1].toLowerCase());
        const [sid, cn] = [value('objectSid'), value('cn')];
        const names = values('sAMAccountName');
        if (filter.includes('(objectClass=user)')) {
          return {
            searchEntries: ad.users.filter((user) =>
              names.length > 0
                ? names.includes(String(user.sAMAccountName).toLowerCase()) ||
                  values('userPrincipalName').includes(String(user.userPrincipalName).toLowerCase())
                : String(user.sid).toLowerCase() === sid),
          };
        }
        return {
          searchEntries: ad.groups
            .filter((group) => (sid ? group.sid.toLowerCase() === sid : group.cn.toLowerCase() === cn))
            .map(({ dn }) => ({ dn })),
        };
      },
    });
  },
}));

import db, { pruneExpiredRevokedJtis } from '@/lib/db/sqlite';
import { verifyCredentials } from '@/lib/ldap';
import { createLocalAdmin } from '@/lib/services/local-user.service';
import {
  authenticate,
  authenticateWithoutPassword,
  logout,
  refreshSession,
  validateSession,
} from '@/lib/services/auth.service';
import { getCurrentUser } from '@/lib/utils/rbac';
import { runWithRequestContext } from '@/lib/utils/request-context';

const DOMAIN_SID = 'S-1-5-21-1000-2000-3000';
const DOMAIN_ADMINS = 'CN=Domain Admins,CN=Users,DC=example,DC=com';
const HELP_DESK = 'CN=Help Desk,OU=Groups,DC=example,DC=com';
const ALICE_SID = `${DOMAIN_SID}-1104`;

function sidBuffer(sid: string): Buffer {
  const [revision, authority, ...subs] = sid.split('-').slice(1).map(Number);
  const buffer = Buffer.alloc(8 + subs.length * 4);
  buffer[0] = revision;
  buffer[1] = subs.length;
  buffer.writeUIntBE(authority, 2, 6);
  subs.forEach((sub, i) => buffer.writeUInt32LE(sub, 8 + i * 4));
  return buffer;
}

const fileTime = (ms: number) => String((ms + 11_644_473_600_000) * 1e4);

function user(overrides: Record<string, unknown> = {}): Entry {
  return {
    dn: 'CN=Alice,OU=Staff,DC=example,DC=com',
    sAMAccountName: 'alice',
    displayName: 'Alice Example',
    cn: 'Alice',
    mail: [],
    memberOf: DOMAIN_ADMINS,
    userAccountControl: '512',
    accountExpires: '9223372036854775807',
    'msDS-User-Account-Control-Computed': '0',
    pwdLastSet: fileTime(Date.now() - 24 * 60 * 60_000),
    sid: ALICE_SID,
    objectSid: sidBuffer(ALICE_SID),
    ...overrides,
  };
}

const signIn = (username = 'alice', password = ad.password) => authenticate({ username, password });

beforeEach(() => {
  for (const name of ['ADMIN_GROUPS', 'OPERATOR_GROUPS', 'ALLOWED_LOGIN_GROUPS']) vi.stubEnv(name, '');
  vi.stubEnv('LDAP_URL', 'ldaps://dc1.example.com:636');
  vi.stubEnv('LDAP_BIND_DN', 'svc@example.com');
  vi.stubEnv('LDAP_BIND_PASSWORD', 'bind-value');
  ad.down = false;
  ad.users = [user()];
  ad.groups = [
    { dn: DOMAIN_ADMINS, cn: 'Domain Admins', sid: `${DOMAIN_SID}-512` },
    { dn: HELP_DESK, cn: 'Help Desk', sid: `${DOMAIN_SID}-1201` },
  ];
  db.prepare('DELETE FROM rate_limit_attempts').run();
  db.prepare('DELETE FROM local_users').run();
  vi.mocked(verifyCredentials).mockClear();
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('roles from groups', () => {
  it('gives the admin role to a member of the real Domain Admins, also when it is renamed', async () => {
    const renamed = 'CN=Domänen-Admins,CN=Users,DC=example,DC=com';
    ad.groups[0] = { dn: renamed, cn: 'Domänen-Admins', sid: `${DOMAIN_SID}-512` };
    ad.users = [user({ memberOf: [renamed] })];
    expect((await signIn()).user.role).toBe('admin');
  });

  it('refuses a member of another group called Domain Admins', async () => {
    const lookalike = 'CN=Domain Admins,OU=Projects,DC=example,DC=com';
    ad.groups.push({ dn: lookalike, cn: 'Domain Admins', sid: `${DOMAIN_SID}-5000` });
    ad.users = [user({ memberOf: lookalike })];
    await expect(signIn()).rejects.toMatchObject({ code: 'invalid' });
  });

  it('matches a name only while it is unique, and always by DN or SID', async () => {
    vi.stubEnv('ALLOWED_LOGIN_GROUPS', 'Help Desk');
    ad.users = [user({ memberOf: HELP_DESK })];
    expect((await signIn()).user.role).toBe('operator');

    ad.groups.push({ dn: 'CN=Help Desk,OU=Other,DC=example,DC=com', cn: 'Help Desk', sid: `${DOMAIN_SID}-5001` });
    await expect(signIn()).rejects.toMatchObject({ code: 'invalid' });

    vi.stubEnv('ALLOWED_LOGIN_GROUPS', `${HELP_DESK};Domain Admins`);
    expect((await signIn()).user.role).toBe('read_only');
    vi.stubEnv('OPERATOR_GROUPS', `${DOMAIN_SID}-1201`);
    expect((await signIn()).user.role).toBe('operator');
  });
});

describe('the name in the sign-in form', () => {
  it.each(['alice', ' ALICE ', 'EXAMPLE\\alice', 'alice@example.com', 'Alice.E@corp.example'])('%s finds the account', async (name) => {
    ad.users = [user({ userPrincipalName: 'alice.e@corp.example' })];
    expect((await signIn(name)).user.samAccountName).toBe('alice');
  });

  it('does not find a logon name through the domain of somebody else', async () => {
    for (const name of ['alice@other.example', 'EXAMPLE\\', 'EXAMPLE\\alice@other.example']) {
      await expect(signIn(name), name).rejects.toMatchObject({ code: 'invalid' });
    }
    expect(verifyCredentials).not.toHaveBeenCalled();
  });

  it('means the account that has it as its principal name, when it is also the logon name of another', async () => {
    const sid = `${DOMAIN_SID}-1105`;
    const bob = user({
      dn: 'CN=Bob,OU=Staff,DC=example,DC=com', sAMAccountName: 'bob', userPrincipalName: 'alice@example.com', sid, objectSid: sidBuffer(sid),
    });
    ad.users = [user(), bob];
    expect((await signIn('alice@example.com')).user.samAccountName).toBe('bob');
  });

  it('counts failures against the account, however its name is written', async () => {
    for (const name of ['alice', 'EXAMPLE\\alice', 'alice@example.com', 'x\\alice', 'ALICE']) {
      await expect(signIn(name, 'wrong')).rejects.toMatchObject({ code: 'invalid' });
    }
    await expect(signIn('alice@example.com')).rejects.toMatchObject({ code: 'locked' });
  });
});

describe('the reason of a refused sign-in in the audit log', () => {
  const reasonFor = async (state: Record<string, unknown>, password = ad.password) => {
    ad.users = [user(state)];
    await expect(signIn('alice', password)).rejects.toMatchObject({ code: 'invalid' });
    return db.prepare("SELECT details FROM audit_log WHERE action = 'login_failed' ORDER BY id DESC").pluck().get();
  };

  it.each([
    ['disabled', { userAccountControl: '514' }],
    ['expired', { accountExpires: '132000000000000000' }],
    ['locked', { 'msDS-User-Account-Control-Computed': '16' }],
    ['must be changed', { pwdLastSet: '0' }],
    ['password has expired', { 'msDS-User-Account-Control-Computed': String(0x800000) }],
  ])('names the state "%s", for which AD refuses the right password too', async (word, state) => {
    vi.mocked(verifyCredentials).mockResolvedValueOnce(false);
    expect(await reasonFor(state)).toMatch(new RegExp(`^Sign-in refused: .*${word}`));
  });

  it.each([
    ['533', 'Sign-in refused: Account is disabled (the password was correct)'],
    ['52e', 'Sign-in refused: Account is disabled, and the password was wrong'],
    // AD says "locked" for any password.
    ['775', 'Sign-in refused: Account is disabled (the password was not confirmed)'],
    [undefined, 'Sign-in refused: Account is disabled (the password was not confirmed)'],
  ])('tells with the AD code %s what is known about the password, and gives the person the same answer', async (code, reason) => {
    const refuse = async (_dn: string, _password: string, onRefused?: (code?: string) => void) => { onRefused?.(code); return false; };
    vi.mocked(verifyCredentials).mockImplementationOnce(refuse).mockImplementationOnce(refuse);
    ad.users = [user({ userAccountControl: '514' })];
    const answer = await signIn().catch((error: unknown) => error);
    expect(await reasonFor({ userAccountControl: '514' })).toBe(reason);
    ad.users = [user()];
    expect(answer).toEqual(await signIn('alice', 'wrong').catch((error: unknown) => error));
  });

  it('does not call a password invalid that AD has accepted', async () => {
    // 530: not at this time of the day. The account itself shows no reason.
    vi.mocked(verifyCredentials).mockImplementationOnce(async (_dn, _password, onRefused) => { onRefused?.('530'); return false; });
    expect(await reasonFor({})).toBe('Sign-in refused: Active Directory does not allow it now (the password was correct)');
  });

  it('does not blame the password change that AD does not ask for', async () => {
    expect(await reasonFor({ pwdLastSet: '0', userAccountControl: '66048' }, 'wrong')).toBe('Invalid credentials provided');
    expect(await reasonFor({}, 'wrong')).toBe('Invalid credentials provided');
    // The groups are no reason for AD to refuse a password.
    expect(await reasonFor({ memberOf: [] }, 'wrong')).toBe('Invalid credentials provided');
  });
});

describe('passkey sign-in', () => {
  it('signs in a working account by its SID', async () => {
    expect((await authenticateWithoutPassword(ALICE_SID, Date.now())).user.samAccountName).toBe('alice');
  });

  it.each([
    ['disabled', { userAccountControl: '514' }],
    ['expired', { accountExpires: '132000000000000000' }],
    ['locked', { 'msDS-User-Account-Control-Computed': '16' }],
    ['without a readable state', { userAccountControl: [] }],
    ['no longer in an allowed group', { memberOf: [] }],
  ])('refuses an account that is %s', async (_name, state) => {
    ad.users = [user(state)];
    await expect(authenticateWithoutPassword(ALICE_SID, Date.now())).rejects.toMatchObject({ code: 'invalid' });
  });

  it('refuses when the name now belongs to another person', async () => {
    const newSid = `${DOMAIN_SID}-2222`;
    ad.users = [user({ sid: newSid, objectSid: sidBuffer(newSid) })];
    await expect(authenticateWithoutPassword(ALICE_SID, Date.now())).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('password change and passkeys', () => {
  it.each([
    ['set after the registration', () => fileTime(Date.now() - 60_000)],
    ['that must be changed', () => '0'],
    ['whose age cannot be read', () => []],
  ])('refuses a passkey of an account with a password %s', async (_name, pwdLastSet) => {
    ad.users = [user({ pwdLastSet: pwdLastSet() })];
    await expect(authenticateWithoutPassword(ALICE_SID, Date.now() - 120_000)).rejects.toMatchObject({ code: 'outdated' });
  });

  it('accepts a passkey that was registered again after the change', async () => {
    ad.users = [user({ pwdLastSet: fileTime(Date.now() - 60_000) })];
    expect((await authenticateWithoutPassword(ALICE_SID, Date.now())).user.samAccountName).toBe('alice');
  });

  it('refuses a passkey when the password never expires and its age is hidden by "must be changed"', async () => {
    ad.users = [user({ userAccountControl: '66048', pwdLastSet: '0' })];
    await expect(authenticateWithoutPassword(ALICE_SID, Date.now())).rejects.toMatchObject({ code: 'outdated' });
  });

  it('does not tell the holder that a disabled account has a new password', async () => {
    ad.users = [user({ userAccountControl: '514', pwdLastSet: '0' })];
    await expect(authenticateWithoutPassword(ALICE_SID, 0)).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('requests that change something', () => {
  const call = (token: string, method = 'POST') =>
    getCurrentUser(new NextRequest('https://ad.example.com/api/users', {
      method, headers: { cookie: `__Host-ad-manager-session=${token}` },
    }));

  it.each([
    ['disabled account', { userAccountControl: '514' }],
    ['account outside the sign-in groups', { memberOf: [] }],
    ['account whose password must be changed', { pwdLastSet: '0' }],
  ])('are refused: %s', async (_name, state) => {
    const { token } = await signIn();
    expect((await call(token))?.role).toBe('admin');
    ad.users = [user(state)];
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(await call(token, method)).toBeNull();
  });

  it.each([
    ['cannot be read', { pwdLastSet: [] }],
    ['is hidden by "must be changed", which AD ignores for a password that never expires', { userAccountControl: '66048', pwdLastSet: '0' }],
  ])('and a refresh work when the password age %s', async (_name, state) => {
    ad.users = [user(state)];
    const { token } = await signIn();
    expect((await call(token))?.role).toBe('admin');
    expect((await refreshSession(token))?.user.role).toBe('admin');
  });

  it('are refused after a password change also when the password never expires', async () => {
    const { token } = await signIn();
    ad.users = [user({ userAccountControl: '66048', pwdLastSet: fileTime(Date.now() + 60_000) })];
    expect(await call(token)).toBeNull();
  });

  it('wait only a short time for AD, unlike sign-in and refresh', async () => {
    ad.deadlines = [];
    const { token } = await signIn();
    await call(token, 'GET');
    await call(token);
    await refreshSession(token);
    expect(ad.deadlines).toEqual([undefined, 5000, undefined]);
  });

  it('use the role that the account has now', async () => {
    vi.stubEnv('ALLOWED_LOGIN_GROUPS', 'Domain Admins,Help Desk');
    const { token } = await signIn();
    ad.users = [user({ memberOf: HELP_DESK })];
    expect((await call(token))?.role).toBe('operator');
  });

  it('keep the session when AD cannot be asked', async () => {
    const { token } = await signIn();
    ad.down = true;
    expect((await call(token))?.role).toBe('admin');
  });

  it('are refused, like reads, after the local administrator was replaced', async () => {
    await createLocalAdmin('rescue', 'Str0ng!Break1', () => {});
    const { token } = await signIn('rescue', 'Str0ng!Break1');
    expect((await call(token))?.role).toBe('admin');
    await createLocalAdmin('other', 'Str0ng!Break1', () => {});
    expect(await call(token)).toBeNull();
    expect(await call(token, 'GET')).toBeNull();
  });
});

describe('local administrator fallback', () => {
  beforeEach(() => createLocalAdmin('rescue', 'Str0ng!Break1', () => {}));

  it('works when AD is unreachable', async () => {
    ad.down = true;
    expect((await signIn('Rescue ', 'Str0ng!Break1')).user.dn).toBe('local:rescue');
    await expect(signIn('rescue', 'wrong')).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('works when AD does not have the account', async () => {
    expect((await signIn('rescue', 'Str0ng!Break1')).user.dn).toBe('local:rescue');
  });

  it('does not work for a name that exists in AD', async () => {
    ad.users.push(user({ sAMAccountName: 'rescue' }));
    await expect(signIn('rescue', 'Str0ng!Break1')).rejects.toMatchObject({ code: 'invalid' });
  });

  it('is not locked by failures of the AD account with the same name', async () => {
    ad.users.push(user({ sAMAccountName: 'rescue' }));
    for (let i = 0; i < 5; i++) await expect(signIn('rescue', 'wrong')).rejects.toMatchObject({ code: 'invalid' });
    await expect(signIn('rescue', 'wrong')).rejects.toMatchObject({ code: 'locked' });
    ad.down = true;
    expect((await signIn('rescue', 'Str0ng!Break1')).user.dn).toBe('local:rescue');
  });
});

describe('local administrator lockout', () => {
  it('holds only for the address that failed', async () => {
    await createLocalAdmin('rescue', 'Str0ng!Break1', () => {});
    ad.down = true;
    const from = (ipAddress: string, password: string) =>
      runWithRequestContext({ requestId: 'r', ipAddress }, () => signIn('rescue', password));
    for (let i = 0; i < 5; i++) await expect(from('192.0.2.1', 'wrong')).rejects.toMatchObject({ code: 'unavailable' });
    await expect(from('192.0.2.1', 'Str0ng!Break1')).rejects.toMatchObject({ code: 'locked' });
    expect((await from('192.0.2.2', 'Str0ng!Break1')).user.dn).toBe('local:rescue');
    await expect(from('192.0.2.1', 'Str0ng!Break1')).rejects.toMatchObject({ code: 'locked' });
  });
});

describe('account lockout', () => {
  it('of an AD account holds for every address', async () => {
    const from = (ipAddress: string, password: string) =>
      runWithRequestContext({ requestId: 'r', ipAddress }, () => signIn('alice', password));
    for (let i = 0; i < 5; i++) await expect(from(`192.0.2.${i}`, 'wrong')).rejects.toMatchObject({ code: 'invalid' });
    await expect(from('192.0.2.9', ad.password)).rejects.toMatchObject({ code: 'locked' });
  });

  it('checks at most five of many simultaneous guesses', async () => {
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => signIn('alice', 'wrong')));
    expect(verifyCredentials).toHaveBeenCalledTimes(5);
    expect(results.filter((r) => r.status === 'rejected' && r.reason.code === 'locked')).toHaveLength(7);
  });

  it('counts every spelling of an unknown name in one bucket and keeps the name out of the logs', async () => {
    for (const typed of ['Hunter2!', ' hunter2!', 'hunter2! ', 'HUNTER2!', 'hunter2!']) {
      await expect(signIn(typed, 'x')).rejects.toMatchObject({ code: 'invalid' });
    }
    await expect(signIn('  Hunter2!  ', 'x')).rejects.toMatchObject({ code: 'locked' });
    const logged = [console.log, console.warn, console.error].flatMap((fn) => vi.mocked(fn).mock.calls.flat().map(String));
    expect(logged.join('\n').toLowerCase()).not.toContain('hunter2');
    expect(JSON.stringify(db.prepare('SELECT key FROM rate_limit_attempts').all())).not.toMatch(/hunter2/i);
  });
});

describe('session refresh', () => {
  it('takes over a changed role and revokes the old token', async () => {
    const { token } = await signIn();
    vi.stubEnv('ALLOWED_LOGIN_GROUPS', 'Help Desk');
    ad.users = [user({ memberOf: HELP_DESK })];
    const refreshed = await refreshSession(token);
    expect(refreshed?.user.role).toBe('operator');
    expect(await validateSession(token)).toBeNull();
    expect((await validateSession(refreshed!.token))?.role).toBe('operator');
  });

  it('ends the session of a disabled or deleted account', async () => {
    const { token } = await signIn();
    ad.users = [user({ userAccountControl: '514' })];
    expect(await refreshSession(token)).toBeNull();
    ad.users = [];
    expect(await refreshSession(token)).toBeNull();
  });

  it('ends the session after a password change', async () => {
    const { token } = await signIn();
    ad.users = [user({ pwdLastSet: fileTime(Date.now() + 60_000) })];
    expect(await refreshSession(token)).toBeNull();
    ad.users = [user({ pwdLastSet: '0' })];
    expect(await refreshSession(token)).toBeNull();
  });

  it.each([['', false], [' and the cleanup', true]])('is over after sign-out%s, also when the token has just expired', async (_name, prune) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { token, expiresAt } = await signIn();
    await logout(token);
    vi.setSystemTime(expiresAt.getTime() + 2000);
    if (prune) pruneExpiredRevokedJtis();
    expect(await validateSession(token)).toBeNull();
    expect(await refreshSession(token)).toBeNull();
  });

  it('keeps the old session when AD cannot be asked', async () => {
    const { token } = await signIn();
    ad.down = true;
    await expect(refreshSession(token)).rejects.toMatchObject({ code: 'unavailable' });
    expect(await validateSession(token)).not.toBeNull();
  });

  it('keeps a local session local, and ends it when the account is replaced', async () => {
    await createLocalAdmin('rescue', 'Str0ng!Break1', () => {});
    const { token } = await signIn('rescue', 'Str0ng!Break1');
    const refreshed = await refreshSession(token);
    expect(decodeJwt(refreshed!.token).local).toBe(true);
    await createLocalAdmin('other', 'Str0ng!Break1', () => {});
    expect(await refreshSession(refreshed!.token)).toBeNull();
  });

  it('cannot be repeated for more than eight hours', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    let session = await signIn();
    for (let minutes = 50; minutes < 480; minutes += 50) {
      vi.setSystemTime(start + minutes * 60_000);
      session = (await refreshSession(session.token))!;
      expect(session.expiresAt.getTime()).toBeLessThanOrEqual(start + 480 * 60_000);
    }
    vi.setSystemTime(start + 481 * 60_000);
    expect(await refreshSession(session.token)).toBeNull();
  });
});
