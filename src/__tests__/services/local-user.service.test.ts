/**
 * Local administrator service tests.
 *
 * Hash/verify/normalise are pure crypto and run unmocked. DB-backed helpers
 * run against a mocked sqlite module (same pattern as api/integration.test.ts)
 * so no real database file is touched.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db/sqlite', () => ({
  getLocalUser: vi.fn(),
  replaceLocalUsers: vi.fn(),
  hasAnyLocalUser: vi.fn(),
}));

import { getLocalUser, replaceLocalUsers } from '@/lib/db/sqlite';
import {
  normaliseUsername,
  hashPassword,
  verifyPasswordHash,
  createLocalAdmin,
  verifyLocalUser,
} from '@/lib/services/local-user.service';

const mockedGet = vi.mocked(getLocalUser);
const mockedReplace = vi.mocked(replaceLocalUsers);

describe('normaliseUsername', () => {
  it('trims and lowercases', () => {
    expect(normaliseUsername('  Admin ')).toBe('admin');
    expect(normaliseUsername('BREAK-GLASS_01')).toBe('break-glass_01');
  });
});

describe('hashPassword / verifyPasswordHash', () => {
  it('round-trips a password', async () => {
    const hash = await hashPassword('Str0ng!Break1');
    expect(await verifyPasswordHash('Str0ng!Break1', hash)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('Str0ng!Break1');
    expect(await verifyPasswordHash('Str0ng!Break2', hash)).toBe(false);
  });

  it('uses unique salts and never embeds the plaintext', async () => {
    const a = await hashPassword('Str0ng!Break1');
    const b = await hashPassword('Str0ng!Break1');
    expect(a).not.toBe(b);
    expect(a).toContain('scrypt$16384$8$1$');
    expect(a).not.toContain('Str0ng!Break1');
  });

  it('rejects malformed or hostile hashes without throwing', async () => {
    await expect(verifyPasswordHash('x', '')).resolves.toBe(false);
    await expect(verifyPasswordHash('x', 'not-a-hash')).resolves.toBe(false);
    await expect(verifyPasswordHash('x', 'md5$1$2$AAAA$BBBB')).resolves.toBe(false);
    // Absurd cost parameters (tampered DB row) must fail closed, not burn CPU.
    await expect(verifyPasswordHash('x', 'scrypt$999999999$8$1$AAAA$BBBB')).resolves.toBe(false);
    await expect(verifyPasswordHash('x', 'scrypt$16384$8$1$!!!$???')).resolves.toBe(false);
  });
});

describe('createLocalAdmin', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stores a normalised username with a verifiable hash', async () => {
    const alongside = () => {};
    const record = await createLocalAdmin('Admin', 'Str0ng!Break1', alongside);
    expect(record.username).toBe('admin');
    expect(mockedReplace).toHaveBeenCalledOnce();
    const [username, hash, displayName, passedOn] = mockedReplace.mock.calls[0];
    expect(username).toBe('admin');
    expect(displayName).toBe('Local Administrator');
    expect(passedOn).toBe(alongside);
    expect(await verifyPasswordHash('Str0ng!Break1', hash)).toBe(true);
  });

  it('rejects empty credentials', async () => {
    await expect(createLocalAdmin('   ', 'Str0ng!Break1', () => {})).rejects.toThrow();
    await expect(createLocalAdmin('admin', '', () => {})).rejects.toThrow();
    expect(mockedReplace).not.toHaveBeenCalled();
  });
});

describe('verifyLocalUser', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns the account for correct credentials', async () => {
    const hash = await hashPassword('Str0ng!Break1');
    mockedGet.mockReturnValue({
      username: 'admin',
      passwordHash: hash,
      displayName: 'Local Administrator',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const record = await verifyLocalUser('ADMIN', 'Str0ng!Break1');
    expect(record).toEqual({ username: 'admin', displayName: 'Local Administrator' });
    expect(mockedGet).toHaveBeenCalledWith('admin');
  });

  it('returns null for a wrong password', async () => {
    mockedGet.mockReturnValue({
      username: 'admin',
      passwordHash: await hashPassword('Str0ng!Break1'),
      displayName: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    await expect(verifyLocalUser('admin', 'wrong')).resolves.toBeNull();
  });

  it('returns null for an unknown user (after a dummy scrypt round)', async () => {
    mockedGet.mockReturnValue(undefined);
    await expect(verifyLocalUser('ghost', 'anything')).resolves.toBeNull();
  });
});
