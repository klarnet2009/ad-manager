// @vitest-environment node
/**
 * Setup route tests — first-time wizard backend, with a real database and
 * configuration file in a temporary data directory of their own.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdirSync, rmSync } from 'node:fs';
import { NextRequest } from 'next/server';

vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR}-setup-route`;
});

const ldap = vi.hoisted(() => ({
  options: [] as Array<{ url: string; tlsOptions: { rejectUnauthorized: boolean } }>,
  bindError: null as Error | null,
  base: 'DC=example,DC=test',
  readable: true,
}));
vi.mock('ldapts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ldapts')>()),
  Client: class {
    constructor(options: (typeof ldap.options)[number]) {
      ldap.options.push(options);
    }
    async bind() {
      if (ldap.bindError) throw ldap.bindError;
    }
    async search(base: string) {
      if (base === '') return { searchEntries: [{ dn: '', defaultNamingContext: ldap.base }] };
      return { searchEntries: ldap.readable && base === ldap.base ? [{ dn: base }] : [] };
    }
    async unbind() {}
  },
}));

import db, { hasAnyLocalUser } from '@/lib/db/sqlite';
import { verifyLocalUser } from '@/lib/services/local-user.service';
import { readStoredConfig, resolveConfigFilePath, writeStoredConfig } from '@/lib/utils/env-writer';
import { announceSetupToken } from '@/lib/utils/setup-token';
import { POST } from '@/app/api/setup/route';
import { POST as VALIDATE } from '@/app/api/setup/validate/route';

const connection = {
  domain: 'example.test',
  server: 'dc1.example.test',
  username: 'svc-adm',
  password: 'Bind#Secret $1',
  useSSL: true,
};
const validBody = { ...connection, localAdminUsername: 'Admin', localAdminPassword: 'Str0ng!Break1' };

function request(path: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const setup = (body: unknown) => POST(request('/api/setup', body));
const validate = (body: unknown) => VALIDATE(request('/api/setup/validate', body));

const CONFIG_KEYS = [
  'LDAP_URL', 'LDAP_BASE_DN', 'LDAP_BIND_DN', 'LDAP_BIND_PASSWORD', 'LDAP_SEARCH_BASE',
  'LDAP_REJECT_UNAUTHORIZED', 'LDAP_REQUIRE_VALID_CERT', 'NEXTAUTH_URL', 'SETUP_TOKEN',
];

beforeEach(() => {
  for (const key of CONFIG_KEYS) vi.stubEnv(key, '');
  vi.stubEnv('NEXTAUTH_SECRET', 'a-test-value-that-is-longer-than-32-characters');
  db.prepare('DELETE FROM local_users').run();
  rmSync(resolveConfigFilePath(), { force: true });
  ldap.options.length = 0;
  ldap.bindError = null;
  ldap.base = 'DC=example,DC=test';
  ldap.readable = true;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/setup', () => {
  it('saves the configuration, applies it to the running process and creates the administrator', async () => {
    const response = await setup({ ...validBody, publicUrl: 'https://ad.example.test/setup' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, restartRequired: false });

    const expected = {
      LDAP_URL: 'ldaps://dc1.example.test:636',
      LDAP_BASE_DN: 'DC=example,DC=test',
      LDAP_BIND_PASSWORD: 'Bind#Secret $1',
      LDAP_REJECT_UNAUTHORIZED: 'true',
      NEXTAUTH_URL: 'https://ad.example.test',
    };
    expect(readStoredConfig()).toMatchObject(expected);
    expect(process.env).toMatchObject(expected);
    expect(JSON.stringify(readStoredConfig())).not.toContain('Str0ng!Break1');
    expect(await verifyLocalUser('admin', 'Str0ng!Break1')).not.toBeNull();
  });

  it('is closed as soon as it succeeded', async () => {
    expect((await setup(validBody)).status).toBe(200);
    const second = await setup({ ...validBody, server: 'evil.example.test', localAdminPassword: 'Attack3r!Pass' });
    expect(second.status).toBe(401);
    expect((await validate(connection)).status).toBe(401);
    expect(process.env.LDAP_URL).toBe('ldaps://dc1.example.test:636');
    expect(await verifyLocalUser('admin', 'Attack3r!Pass')).toBeNull();
  });

  it('stays closed when the configuration is lost but the database is not', async () => {
    await setup(validBody);
    vi.stubEnv('LDAP_URL', '');
    rmSync(resolveConfigFilePath());
    expect((await setup(validBody)).status).toBe(401);
  });

  it('lets only one of two simultaneous requests through', async () => {
    const responses = await Promise.all([
      setup(validBody),
      setup({ ...validBody, localAdminUsername: 'other', localAdminPassword: 'Attack3r!Pass' }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM local_users').get()).toEqual({ n: 1 });
  });

  it('changes nothing and stays open when the file cannot be written', async () => {
    const blocker = `${resolveConfigFilePath()}.tmp`;
    mkdirSync(blocker, { recursive: true });
    try {
      expect((await setup(validBody)).status).toBe(500);
    } finally {
      rmSync(blocker, { recursive: true });
    }
    expect(hasAnyLocalUser()).toBe(false);
    expect(process.env.LDAP_URL).toBe('');
    expect((await setup(validBody)).status).toBe(200);
  });

  it('needs the token from the server log in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await setup(validBody)).status).toBe(401);

    announceSetupToken();
    const setupToken = String(log.mock.calls.at(-1)![0]).split(' ').at(-1)!;
    expect((await setup({ ...validBody, setupToken: 'wrong' })).status).toBe(401);
    expect((await setup({ ...validBody, setupToken })).status).toBe(200);
    expect((await setup({ ...validBody, setupToken })).status).toBe(401);
  });

  it('replaces the earlier administrator and keeps other settings on reconfiguration', async () => {
    writeStoredConfig({ NEXTAUTH_SECRET: 'kept' });
    await setup(validBody);
    vi.stubEnv('SETUP_TOKEN', 'operator-token');
    const response = await setup({
      ...validBody, server: 'dc2.example.test', localAdminUsername: 'rescue', setupToken: 'operator-token',
    });
    expect(await response.json()).toMatchObject({ success: true, restartRequired: true });
    expect(readStoredConfig()).toMatchObject({ LDAP_URL: 'ldaps://dc2.example.test:636', NEXTAUTH_SECRET: 'kept' });
    expect(await verifyLocalUser('admin', 'Str0ng!Break1')).toBeNull();
    expect(await verifyLocalUser('rescue', 'Str0ng!Break1')).not.toBeNull();
  });

  it('refuses values that the server environment would override', async () => {
    vi.stubEnv('LDAP_BIND_PASSWORD', 'from-the-environment');
    const response = await setup(validBody);
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain('LDAP_BIND_PASSWORD');
    expect(hasAnyLocalUser()).toBe(false);
  });

  it('refuses ldap:// in production before it sends the password', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SETUP_TOKEN', 'operator-token');
    const plaintext = { useSSL: false, setupToken: 'operator-token' };
    expect((await setup({ ...validBody, ...plaintext })).status).toBe(400);
    expect((await validate({ ...connection, ...plaintext })).status).toBe(400);
    expect(ldap.options).toHaveLength(0);
  });

  it('refuses a configuration with which the server would not start again', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SETUP_TOKEN', 'operator-token');
    vi.stubEnv('LDAP_REQUIRE_VALID_CERT', 'true');
    const response = await setup({ ...validBody, verifyCertificate: false, setupToken: 'operator-token' });
    expect(response.status).toBe(400);
    expect(readStoredConfig()).toEqual({});
  });

  it.each([
    ['a missing local administrator', connection],
    ['a weak password', { ...validBody, localAdminPassword: 'weak' }],
    ['an unknown key', { ...validBody, NEXTAUTH_SECRET: 'x' }],
    ['a public address that is not a web address', { ...validBody, publicUrl: 'javascript:alert(1)' }],
  ])('rejects %s', async (_name, body) => {
    expect((await setup(body)).status).toBe(400);
    expect(hasAnyLocalUser()).toBe(false);
  });
});

describe('POST /api/setup/validate', () => {
  it('verifies the certificate unless the operator turns it off', async () => {
    expect((await validate(connection)).status).toBe(200);
    expect((await validate({ ...connection, verifyCertificate: false })).status).toBe(200);
    expect(ldap.options.map((o) => o.tlsOptions.rejectUnauthorized)).toEqual([true, false]);
  });

  it('refuses a domain name that is not the DNS name of the directory, although the bind works', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const domain of ['EXAMPLE', 'upn-suffix.test']) {
      const response = await validate({ ...connection, domain });
      expect(response.status).toBe(400);
      expect((await response.json()).error).toContain('Enter example.test as the domain name');
    }
    expect((await validate({ ...connection, domain: 'Example.TEST' })).status).toBe(200);
  });

  it('refuses a bind account that cannot read the domain', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ldap.readable = false;
    expect((await (await validate(connection)).json()).error).toContain('cannot read the domain');
  });

  it('names the groups that may sign in', async () => {
    expect((await (await validate(connection)).json()).signInGroups).toEqual(['Domain Admins', 'Enterprise Admins']);
  });

  it.each([
    [{ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, /could not be verified/],
    [{ code: 'ERR_TLS_CERT_ALTNAME_INVALID' }, /not issued for dc1\.example\.test/],
    [{ code: 'CERT_HAS_EXPIRED' }, /has expired/],
    [{ code: 'ENOTFOUND' }, /could not be found/],
    [{ code: 'ECONNREFUSED' }, /No connection/],
    [{ message: 'Connection timeout' }, /No connection/],
    [{ code: 'ECONNRESET' }, /not with a secure connection/],
    [{ name: 'InvalidCredentialsError', code: 49 }, /refused the bind account/],
    [{ message: 'raw server text' }, /^The connection failed\. The server log holds the reason\.$/],
  ])('says what to do about %o', async (failure, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    ldap.bindError = Object.assign(new Error('raw server text'), failure);
    expect((await (await validate(connection)).json()).error).toMatch(expected);
  });
});
