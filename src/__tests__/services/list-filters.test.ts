import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterParser, UnavailableCriticalExtensionError } from 'ldapts';
import { LDAPSearchLimits } from '@/lib/config';
import { buildGroupFilter, buildUserFilter, parseUserEntry } from '@/lib/ldap/queries';
import { listComputers } from '@/lib/services/computer.service';
import { withLinkedPolicies } from '@/lib/services/ou.service';
import { listExpiringPasswords, listUsers } from '@/lib/services/user.service';

const ldap = vi.hoisted(() => ({ search: vi.fn(), fetchProgressive: vi.fn() }));
vi.mock('@/lib/ldap', async (original) => ({
  ...(await original<object>()),
  withLdap: async (operation: (client: unknown) => unknown) => operation({ search: ldap.search }),
  fetchProgressive: ldap.fetchProgressive,
  getCachedList: (_key: string, load: () => unknown) => load(),
}));
vi.mock('@/lib/services/domain.service', () => ({
  getMaxPwdAge: async () => ({ maxAgeMs: 42 * 86_400_000, neverExpires: false }),
}));

const PAST = '132000000000000000';
const entry = (name: string, attributes: object = {}) => ({
  dn: `CN=${name},OU=Staff,DC=example,DC=com`, cn: name, sAMAccountName: name, displayName: name, userAccountControl: '512',
  accountExpires: '9223372036854775807', lockoutTime: '0', 'msDS-User-Account-Control-Computed': '0', ...attributes,
});
const LOCK = { lockoutTime: PAST, 'msDS-User-Account-Control-Computed': '16' };
const PEOPLE = [
  entry('active'),
  entry('locked', LOCK),
  // The lockout is over, but AD keeps its time.
  entry('was-locked', { lockoutTime: PAST }),
  entry('expired', { accountExpires: PAST }),
  entry('disabled', { userAccountControl: '514' }),
  entry('disabled-and-locked', { userAccountControl: '514', ...LOCK }),
];

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  ldap.search.mockReset().mockResolvedValue({ searchEntries: PEOPLE });
  // This directory does not sort, so every order is made here.
  ldap.fetchProgressive.mockReset().mockRejectedValue(new UnavailableCriticalExtensionError());
});

describe('the order of the users', () => {
  const people = [
    entry('krbtgt', { displayName: [] }), entry('Zed'), entry('Administrator', { displayName: [] }), entry('anna'),
    entry('late', { lastLogonTimestamp: '133000000000000000' }), entry('early', { lastLogonTimestamp: '132000000000000000' }),
  ];
  const order = async (params: object) => {
    ldap.search.mockResolvedValue({ searchEntries: people });
    return (await listUsers({ pageSize: 100, ...params })).items.map((user) => user.cn);
  };

  it('goes by the shown name', async () => {
    expect(await order({})).toEqual(['Administrator', 'anna', 'early', 'krbtgt', 'late', 'Zed']);
    expect((await order({ sortOrder: 'desc' })).slice(0, 3)).toEqual(['Zed', 'late', 'krbtgt']);
  });

  it('is the one of the directory for other attributes: a missing value counts as the largest', async () => {
    ldap.search.mockResolvedValue({ searchEntries: people });
    expect((await order({ sortBy: 'lastLogon' })).slice(-4)).toEqual(['Administrator', 'anna', 'krbtgt', 'Zed']);
  });

  it('compares times as times', async () => {
    expect((await order({ sortBy: 'lastLogon' })).slice(0, 2)).toEqual(['early', 'late']);
  });
});

it('reads the locked accounts again for every first page', async () => {
  await listUsers({ status: 'locked' });
  await listUsers({ status: 'locked', page: 2 });
  await listUsers({ status: 'disabled' });
  expect(ldap.fetchProgressive.mock.calls.map(([, , options]) => options.maxAgeMs !== undefined)).toEqual([true, false, false]);
});

describe('the state of an account', () => {
  it('comes from the computed flag, not from the time of an old lockout', () => {
    const states = PEOPLE.map((person) => parseUserEntry(person)).map(({ accountState, lockedAt }) => [accountState, lockedAt === null]);
    expect(states).toEqual([
      ['active', true], ['locked', false], ['active', true], ['expired', true], ['disabled', true], ['disabled', false],
    ]);
  });

  it('is unknown for the lockout when the flag cannot be read', () => {
    expect(parseUserEntry(entry('x', { 'msDS-User-Account-Control-Computed': undefined }))).toMatchObject({ accountState: 'active', lockedAt: undefined });
  });

  it.each([
    ['active', ['active', 'was-locked']],
    ['locked', ['locked']],
    ['expired', ['expired']],
    ['disabled', ['disabled', 'disabled-and-locked']],
  ] as const)('filters the list for "%s" on both search paths', async (status, names) => {
    const list = await listUsers({ status, pageSize: 100 });
    expect(list.items.map((user) => user.cn)).toEqual(names);
    expect(list.total).toBe(names.length);

    const [, , options] = ldap.fetchProgressive.mock.calls[0];
    const full = ldap.search.mock.calls.map(([, { filter }]) => filter as string).at(-1)!;
    const found = PEOPLE.map(options.parse).filter(options.keep) as { cn: string }[];
    expect(found.map((user) => user.cn)).toEqual(names);
    expect(options.filter).toBe(`(&${full}(displayName=*))`);
    expect(() => FilterParser.parseString(options.filter)).not.toThrow();
  });

  it('asks AD only for accounts that can be in that state', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 23, 10, 5, 42));
    expect(buildUserFilter({ status: 'locked' })).toContain('(lockoutTime>=1)');
    expect(buildUserFilter({ status: 'disabled' })).toContain('(userAccountControl:1.2.840.113556.1.4.803:=2)');
    const expired = buildUserFilter({ status: 'expired' });
    expect(expired).toContain('(accountExpires>=1)');
    // The next page of the list comes seconds later and must find the same search in the cache.
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 23, 10, 5, 59));
    expect(buildUserFilter({ status: 'expired' })).toBe(expired);
  });
});

it('keeps one search for all pages of the expiring passwords', async () => {
  ldap.fetchProgressive.mockResolvedValue({ items: [], done: true });
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 23, 10, 5, 1));
  await listExpiringPasswords({ page: 1 });
  now.mockReturnValue(Date.UTC(2026, 11, 23, 10, 5, 30));
  await listExpiringPasswords({ page: 2 });
  expect(ldap.fetchProgressive.mock.calls[0][0]).toBe(ldap.fetchProgressive.mock.calls[1][0]);
});

it('says when a list ends at the limit of the server', async () => {
  ldap.fetchProgressive.mockResolvedValueOnce({ items: PEOPLE, done: true, limited: true });
  expect(await listUsers()).toMatchObject({ limited: true });
  expect((await listUsers()).limited).toBeUndefined();
  ldap.search.mockResolvedValue({ searchEntries: Array.from({ length: LDAPSearchLimits.maxResults }, () => PEOPLE[0]) });
  expect(await listUsers()).toMatchObject({ limited: true, total: LDAPSearchLimits.maxResults });
});

it('searches computers in the chosen OU', async () => {
  await listComputers({ ou: 'OU=Workstations,DC=example,DC=com' });
  expect(ldap.search.mock.calls[0][0]).toBe('OU=Workstations,DC=example,DC=com');
});

it('finds computers by the kind that the page shows', async () => {
  const kindOf = async (kind: 'dc' | 'server' | 'workstation') => {
    ldap.search.mockClear();
    await listComputers({ kind });
    const { filter } = ldap.search.mock.calls[0][1];
    expect(() => FilterParser.parseString(filter)).not.toThrow();
    return filter as string;
  };
  // 0x2000 is a domain controller, 0x4000000 a read-only one.
  const isDc = `(userAccountControl:1.2.840.113556.1.4.804:=${0x2000 + 0x4000000})`;
  expect(await kindOf('dc')).toBe(`(&(objectClass=computer)${isDc})`);
  expect(await kindOf('server')).toContain(`(!${isDc})(operatingSystem=*server*)`);
  // A computer that has not joined yet has no operating system.
  expect(await kindOf('workstation')).toContain(`(!${isDc})(|(!(operatingSystem=*))`);
});

it('filters groups by scope', () => {
  expect(buildGroupFilter({ groupScope: 'universal' })).toContain('(groupType:1.2.840.113556.1.4.803:=8)');
});

it('names the policies that are linked to an OU, and shows the GUID of one that is gone', async () => {
  const GUID = '{31B2F340-016D-11D2-945F-00C04FB984F9}';
  const link = (guid: string, options: number) => `[LDAP://cn=${guid},cn=policies,cn=system,DC=example,DC=com;${options}]`;
  ldap.search.mockResolvedValue({ searchEntries: [{ dn: `CN=${GUID},CN=Policies`, cn: GUID, displayName: 'Baseline' }] });
  const [ou] = await withLinkedPolicies([
    { dn: 'OU=Staff,DC=example,DC=com', name: 'Staff', blocksInheritance: false, gPLink: link('{GONE}', 1) + link(GUID.toLowerCase(), 2) },
  ]);
  expect(ou.linkedPolicies).toEqual([
    { gpoId: GUID.toLowerCase(), gpoName: 'Baseline', enabled: true, enforced: true, order: 1 },
    { gpoId: '{GONE}', gpoName: '{GONE}', enabled: false, enforced: false, order: 2 },
  ]);
});
