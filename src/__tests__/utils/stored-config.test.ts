// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  applyStoredConfig,
  ensureAuthSecret,
  findPinnedKeys,
  readStoredConfig,
  resolveConfigFilePath,
  writeStoredConfig,
} from '@/lib/utils/env-writer';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'ad-manager-config-'));
  vi.stubEnv('DATA_DIR', dir);
  vi.stubEnv('LDAP_URL', '');
  vi.stubEnv('LDAP_BIND_PASSWORD', '');
  vi.stubEnv('NEXTAUTH_SECRET', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('stored setup configuration', () => {
  it('returns a password with every special character unchanged after a restart', () => {
    const password = `a#b $HOME \${X} "q" 'x' \\n \\ =;&\` äß `;
    writeStoredConfig({ LDAP_BIND_PASSWORD: password });
    applyStoredConfig();
    expect(process.env.LDAP_BIND_PASSWORD).toBe(password);
  });

  it('keeps the other keys when some are written again', () => {
    writeStoredConfig({ LDAP_URL: 'ldaps://dc1.example.com:636', NEXTAUTH_SECRET: 'kept' });
    writeStoredConfig({ LDAP_URL: 'ldaps://dc2.example.com:636' });
    expect(readStoredConfig()).toEqual({ LDAP_URL: 'ldaps://dc2.example.com:636', NEXTAUTH_SECRET: 'kept' });
  });

  it('does not override a real environment variable', () => {
    writeStoredConfig({ LDAP_URL: 'ldaps://stored.example.com:636' });
    vi.stubEnv('LDAP_URL', 'ldaps://real.example.com:636');
    applyStoredConfig();
    expect(process.env.LDAP_URL).toBe('ldaps://real.example.com:636');
  });

  it('reports only values that would come back from the server environment', () => {
    writeStoredConfig({ LDAP_URL: 'ldaps://dc1.example.com:636' });
    applyStoredConfig();
    const next = { LDAP_URL: 'ldaps://dc2.example.com:636' };
    expect(findPinnedKeys(next)).toEqual([]);
    vi.stubEnv('LDAP_URL', 'ldaps://env.example.com:636');
    expect(findPinnedKeys(next)).toEqual(['LDAP_URL']);
  });

  it('refuses a damaged file instead of treating the app as not configured', () => {
    writeFileSync(resolveConfigFilePath(), '{');
    expect(() => applyStoredConfig()).toThrow(/Cannot read/);
  });

  it('generates the session key once', () => {
    ensureAuthSecret();
    const secret = process.env.NEXTAUTH_SECRET!;
    expect(secret.length).toBeGreaterThanOrEqual(32);
    vi.stubEnv('NEXTAUTH_SECRET', '');
    applyStoredConfig();
    expect(process.env.NEXTAUTH_SECRET).toBe(secret);
  });

  it.skipIf(process.platform === 'win32')('is readable only by its owner', () => {
    writeStoredConfig({ LDAP_BIND_PASSWORD: 'x' });
    writeStoredConfig({ LDAP_BIND_PASSWORD: 'y' });
    expect(statSync(resolveConfigFilePath()).mode & 0o777).toBe(0o600);
  });
});
