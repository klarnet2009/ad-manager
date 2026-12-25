import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runEnvValidation, validateEnvironment } from '@/lib/config/env-validator';
import { sessionMaxAge } from '@/lib/config/session-age';

const GOOD: Record<string, string> = {
  NODE_ENV: 'production',
  NEXTAUTH_SECRET: 'k3J9x-Qv7Lm2Rz8Tn4Wb6Yc1Hd5Pf0SgAeUo',
  LDAP_URL: 'ldaps://dc1.example.com:636',
  LDAP_BASE_DN: 'DC=example,DC=com',
  LDAP_SEARCH_BASE: 'DC=example,DC=com',
  LDAP_BIND_DN: 'svc@example.com',
  LDAP_BIND_PASSWORD: 'bind-value-1',
  NEXTAUTH_URL: 'https://ad.example.com',
  ENABLE_DEMO_MODE: '',
  SETUP_TOKEN: '',
  NODE_TLS_REJECT_UNAUTHORIZED: '',
};

beforeEach(() => {
  for (const [key, value] of Object.entries(GOOD)) vi.stubEnv(key, value);
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('production start', () => {
  it('works with a complete configuration', () => {
    expect(() => runEnvValidation()).not.toThrow();
  });

  it.each([
    ['no session secret', 'NEXTAUTH_SECRET', ''],
    ['a short session secret', 'NEXTAUTH_SECRET', 'short'],
    ['a placeholder session secret', 'NEXTAUTH_SECRET', 'change-me-in-production-0123456789abcdef'],
    ['demo mode', 'ENABLE_DEMO_MODE', 'true'],
    ['plain LDAP', 'LDAP_URL', 'ldap://dc1.example.com'],
    ['TLS checks switched off for the process', 'NODE_TLS_REJECT_UNAUTHORIZED', '0'],
    ['a setup token that can be guessed', 'SETUP_TOKEN', 'letmein'],
  ])('is refused with %s', (_name, key, value) => {
    vi.stubEnv(key, value);
    expect(() => runEnvValidation()).toThrow(/Environment validation failed/);
  });
});

it('warns for each group that is set by a plain name', () => {
  const groupWarnings = (env: Record<string, string>) =>
    validateEnvironment({ ...GOOD, ...env } as unknown as NodeJS.ProcessEnv).warnings.filter((text) => text.includes('plain name'));

  expect(groupWarnings({})).toEqual([]);
  expect(groupWarnings({
    ADMIN_GROUPS: 'domain admins,Enterprise Admins',
    ALLOWED_LOGIN_GROUPS: 'CN=Help Desk,OU=Groups,DC=example,DC=com;S-1-5-21-1-2-3-1201;Domain Admins',
  })).toEqual([]);
  expect(groupWarnings({ OPERATOR_GROUPS: 'Help Desk,Support Staff', ALLOWED_LOGIN_GROUPS: 'Domain Admins,Help Desk' })).toEqual([
    expect.stringContaining('OPERATOR_GROUPS names the group "Help Desk"'),
    expect.stringContaining('OPERATOR_GROUPS names the group "Support Staff"'),
    expect.stringContaining('ALLOWED_LOGIN_GROUPS names the group "Help Desk"'),
  ]);
});

it.each(['abc', '1h', '0', '-5', '59999', '1e6'])('refuses a session length of "%s"', (value) => {
  vi.stubEnv('SESSION_MAX_AGE', value);
  expect(() => runEnvValidation()).toThrow(/SESSION_MAX_AGE must be a whole number/);
  expect(sessionMaxAge()).toBe(3_600_000);
});

it('takes a session length of a minute or more, up to 8 hours', () => {
  for (const [value, length] of [['', 3_600_000], ['60000', 60_000], ['99999999', 28_800_000]] as const) {
    vi.stubEnv('SESSION_MAX_AGE', value);
    expect(() => runEnvValidation()).not.toThrow();
    expect(sessionMaxAge()).toBe(length);
  }
});

it.each(['0', '-5', 'forever', '1.5', '90 days', '1e3'])('refuses a retention of "%s" days', (value) => {
  vi.stubEnv('AUDIT_LOG_RETENTION_DAYS', value);
  expect(() => runEnvValidation()).toThrow(/AUDIT_LOG_RETENTION_DAYS must be a whole number/);
  vi.stubEnv('AUDIT_LOG_RETENTION_DAYS', '');
  vi.stubEnv('DIAGNOSTICS_RETENTION_DAYS', value);
  expect(() => runEnvValidation()).toThrow(/DIAGNOSTICS_RETENTION_DAYS/);
});
