import { beforeEach, expect, it, vi } from 'vitest';
import { FilterParser } from 'ldapts';
import { listExpiringPasswords } from '@/lib/services/user.service';

const ldap = vi.hoisted(() => ({ search: vi.fn(), fetchProgressive: vi.fn() }));
vi.mock('@/lib/ldap', () => ({
  withLdap: (operation: (client: unknown) => unknown) => operation({ search: ldap.search }),
  fetchProgressive: ldap.fetchProgressive,
  getCachedList: (_key: string, load: () => unknown) => load(),
  countEntries: vi.fn(),
}));
vi.mock('@/lib/services/domain.service', () => ({
  getMaxPwdAge: async () => ({ maxAgeMs: 42 * 86_400_000, neverExpires: false }),
}));

const NOW = Date.UTC(2026, 11, 23);
const fileTime = (ms: number) => (BigInt(ms) + BigInt(11_644_473_600_000)) * BigInt(10_000);

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  ldap.search.mockReset().mockResolvedValue({ searchEntries: [] });
  ldap.fetchProgressive.mockReset().mockResolvedValue({ items: [], done: true });
});

it('leaves out disabled, never-expiring and expired accounts on both search paths', async () => {
  await listExpiringPasswords();
  const { filter } = ldap.fetchProgressive.mock.calls[0][2];

  ldap.fetchProgressive.mockRejectedValue(new Error('Pinned-slot cap reached'));
  await listExpiringPasswords();
  expect(ldap.search.mock.calls[0][1].filter).toBe(filter);

  expect(() => FilterParser.parseString(filter)).not.toThrow();
  expect(filter).toContain('(!(userAccountControl:1.2.840.113556.1.4.803:=2))');
  expect(filter).toContain('(!(userAccountControl:1.2.840.113556.1.4.803:=65536))');
  expect(filter).toContain(`(|(!(accountExpires=*))(accountExpires=0)(accountExpires>=${fileTime(NOW)}))`);
});

it('separates passwords that still work from expired ones', async () => {
  const oldestValid = `(pwdLastSet>=${fileTime(NOW - 42 * 86_400_000)})`;
  await listExpiringPasswords({ days: 7, expired: false });
  await listExpiringPasswords({ days: 7, expired: true });
  const [valid, expired] = ldap.fetchProgressive.mock.calls.map((call) => call[2].filter as string);
  expect(valid.endsWith(`${oldestValid})`)).toBe(true);
  expect(expired.endsWith(`(!${oldestValid}))`)).toBe(true);
  expect(() => FilterParser.parseString(expired)).not.toThrow();
});
