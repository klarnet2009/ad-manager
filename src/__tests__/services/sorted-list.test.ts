import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterParser, UnavailableCriticalExtensionError, type ServerSideSortingRequestControl } from 'ldapts';
import { LDAPSearchLimits, UserAttributes, GroupAttributes } from '@/lib/config';
import { listComputers } from '@/lib/services/computer.service';
import { listGroups } from '@/lib/services/group.service';
import { listExpiringPasswords, listUsers } from '@/lib/services/user.service';

type Entry = Record<string, string | string[]> & { dn: string };
const ad = vi.hoisted(() => ({
  entries: [] as Entry[],
  /** The number of paused searches that the pool still allows. */
  pausedSearches: 0,
  refusesToSort: false,
  lost: false,
  /** Sorts as Windows probably does: "Š" stands beside "S". */
  isAlphabetic: false,
}));

/** Byte order, which is not the order of a person: "Z" comes before "a", and "Ž" after both. */
function inDirectoryOrder(filter: string, attribute: string, descending: boolean): Entry[] {
  const [has, hasNot] = [filter.includes('(displayName=*)') && !filter.includes('(!(displayName=*))'), filter.includes('(!(displayName=*))')];
  const value = (entry: Entry) => String(entry[attribute] ?? '');
  const order = (a: Entry, b: Entry) => {
    if (!value(a) !== !value(b)) return value(a) ? -1 : 1;
    if (ad.isAlphabetic) return value(a).localeCompare(value(b), 'en');
    return value(a) < value(b) ? -1 : value(a) > value(b) ? 1 : 0;
  };
  const found = ad.entries.filter((entry) => (has ? !!entry.displayName : hasNot ? !entry.displayName : true));
  if (attribute) found.sort((a, b) => (descending ? order(b, a) : order(a, b)));
  return found;
}

vi.mock('@/lib/ldap', () => ({
  getCachedList: (_key: string, load: () => unknown) => load(),
  countEntries: vi.fn(),
  fetchProgressive: vi.fn(async (_key: string, needed: number, options: {
    filter: string; sortAttribute: string; sortDescending: boolean; parse: (entry: Entry) => unknown;
  }) => {
    if (ad.refusesToSort) throw new UnavailableCriticalExtensionError();
    if (ad.pausedSearches-- <= 0) throw new Error('Pinned-slot cap reached');
    const all = inDirectoryOrder(options.filter, options.sortAttribute, options.sortDescending).map(options.parse);
    return { items: all.slice(0, needed), done: needed >= all.length };
  }),
  withLdap: async (operation: (client: unknown) => unknown) => operation({
    search: async (_base: string, options: { filter: string }, control?: ServerSideSortingRequestControl) => {
      if (options.filter.includes('primaryGroupID')) return { searchEntries: [] };
      if (control && ad.lost) throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
      if (control && ad.refusesToSort) throw new UnavailableCriticalExtensionError();
      const [value] = control?.values ?? [];
      return { searchEntries: inDirectoryOrder(options.filter, value?.attributeType ?? '', value?.reverseOrder ?? false) };
    },
  }),
}));
vi.mock('@/lib/services/domain.service', () => ({
  getMaxPwdAge: async () => ({ maxAgeMs: 42 * 86_400_000, neverExpires: false }),
}));

const NOW = Date.UTC(2026, 11, 23);
const fileTime = (ms: number) => String((BigInt(ms) + BigInt(11_644_473_600_000)) * BigInt(10_000));
const entry = (cn: string, attributes: object = {}): Entry => ({
  dn: `CN=${cn},OU=Staff,DC=example,DC=com`, cn, sAMAccountName: cn.toLowerCase(), displayName: cn, userAccountControl: '512', ...attributes,
});
const NAMES = ['zeta', 'Žagars', 'anna', 'Bob', 'Ābols', 'alpha', 'Zed', 'bert', 'Čaks', 'Carl', 'émile', 'Emil'];

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  Object.assign(ad, { pausedSearches: 0, refusesToSort: false, lost: false, isAlphabetic: false });
  // The time of the last password change runs against the names.
  ad.entries = NAMES.map((name, i) => entry(name, { title: `Title ${12 - i}`, pwdLastSet: fileTime(NOW - (i + 1) * 3_600_000 - 41 * 86_400_000) }));
});

type List = (page: { page: number; pageSize: number; sortBy?: string; sortOrder?: 'asc' | 'desc' }) => Promise<{ items: { cn: string }[]; totalPages: number }>;

/** Reads page after page, as a person who scrolls. Only the first `paused` pages get a paused search. */
async function scroll(list: List, params: object = {}, paused = 1): Promise<string[]> {
  ad.pausedSearches = paused;
  const seen: string[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const answer = await list({ ...params, page, pageSize: 5 });
    seen.push(...answer.items.map((row) => row.cn));
    pages = answer.totalPages;
  }
  return seen;
}

describe('a list whose pages are read in different ways', () => {
  it.each<[string, List, string[]]>([
    ['users', listUsers, ['displayName', 'title', 'samAccountName']],
    ['expiring passwords', listExpiringPasswords, ['daysUntilExpiry', 'displayName']],
    ['groups', listGroups, ['cn', 'samAccountName']],
    ['computers', listComputers, ['cn', 'dNSHostName']],
  ])('has every one of the %s once', async (_name, list, sorts) => {
    for (const sortBy of sorts) {
      for (const sortOrder of ['asc', 'desc'] as const) {
        const seen = await scroll(list, { sortBy, sortOrder });
        expect([...seen].sort(), `${sortBy} ${sortOrder}`).toEqual([...NAMES].sort());
      }
    }
  });

  it('fails instead of going on in another order when the connection is lost', async () => {
    ad.lost = true;
    await expect(scroll(listUsers)).rejects.toThrow('reset');
  });

  it('says with every page whether it follows the one before', async () => {
    const read = async (page: number) => (ad.pausedSearches = 1, listUsers({ page, pageSize: 5 }));
    const first = await read(1);
    // Somebody changes an account, which moves nobody.
    ad.entries = ad.entries.map((user) => (user.cn === 'Bob' ? { ...user, title: 'Clerk' } : user));
    const second = await read(2);
    expect(second.order!.before).toBe(first.order!.after);
    expect((await read(3)).order!.before).toBe(second.order!.after);

    // One leaves the first page, so one of the second page moves up and is on neither.
    ad.entries = ad.entries.filter((user) => user.dn !== first.items[0].dn);
    expect((await read(2)).order!.before).not.toBe(first.order!.after);
  });

  it('is sorted here, on every page, when the directory refuses to sort', async () => {
    ad.refusesToSort = true;
    expect(await scroll(listUsers, {}, 9)).toEqual([...NAMES].sort(new Intl.Collator('en').compare));
  });
});

describe('accounts without a display name', () => {
  beforeEach(() => {
    ad.entries = [
      ...['Anna', 'Bert', 'Carl', 'Karl', 'Lena', 'Zoe'].map((name) => entry(name)),
      ...['krbtgt', 'Administrator', 'zz-last'].map((name) => entry(name, { displayName: [] as string[] })).map(({ displayName: _none, ...rest }) => rest as Entry),
    ];
  });

  const ASCENDING = ['Administrator', 'Anna', 'Bert', 'Carl', 'Karl', 'krbtgt', 'Lena', 'Zoe', 'zz-last'];
  it.each([[0], [1], [2], [9]])('stand where their shown name belongs, with %i paused searches', async (paused) => {
    expect(await scroll(listUsers, {}, paused)).toEqual(ASCENDING);
    expect(await scroll(listUsers, { sortOrder: 'desc' }, paused)).toEqual([...ASCENDING].reverse());
  });

  it.each([[0], [1], [2], [9]])('do not stand among names that the directory puts after Z, with %i paused searches', async (paused) => {
    ad.entries.push(...['Ābols', 'Čaks', 'Žagars'].map((name) => entry(name)));
    const all = [...ASCENDING.slice(0, -1), 'Ābols', 'Čaks', 'Žagars'];
    ad.entries = ad.entries.filter((user) => user.cn !== 'zz-last');
    expect(await scroll(listUsers, {}, paused)).toEqual(all);
    expect(await scroll(listUsers, { sortOrder: 'desc' }, paused)).toEqual([...all].reverse());
  });
});

it('places accounts without a display name also when the directory sorts Š beside S', async () => {
  const unnamed = (name: string) => {
    const { displayName: _none, ...rest } = entry(name);
    return rest as Entry;
  };
  const named = ['Anna', 'Cat', 'Čudars', 'Eva', 'Straume', 'Švarcs', 'Zoe'];
  ad.entries = [...named.map((name) => entry(name)), ...['Dan', 'svc-backup'].map(unnamed)];
  ad.isAlphabetic = true;
  // The first list shows how this directory sorts.
  await listUsers();
  const all = ['Anna', 'Cat', 'Čudars', 'Dan', 'Eva', 'Straume', 'Švarcs', 'svc-backup', 'Zoe'].sort(new Intl.Collator('en').compare);
  for (const paused of [0, 1, 9]) {
    expect(await scroll(listUsers, {}, paused)).toEqual(all);
    expect(await scroll(listUsers, { sortOrder: 'desc' }, paused)).toEqual([...all].reverse());
  }
});

it('puts the password that expires first on top, also among those of one day', async () => {
  for (const refusesToSort of [false, true]) {
    ad.refusesToSort = refusesToSort;
    expect(await scroll(listExpiringPasswords, {}, 0)).toEqual([...NAMES].reverse());
  }
});

it('counts whole days in both directions', async () => {
  const since = (days: number) => fileTime(NOW + (days - 42) * 86_400_000);
  ad.entries = [entry('a', { pwdLastSet: since(-100.8) }), entry('b', { pwdLastSet: since(-0.8) }), entry('c', { pwdLastSet: since(0.5) }), entry('d', { pwdLastSet: since(3.2) })];
  const { items } = await listExpiringPasswords();
  expect(items.map((user) => user.daysUntilExpiry)).toEqual([-100, 0, 0, 3]);
});

it('ends at the limit of the server also when the directory ignores it', async () => {
  ad.entries = Array.from({ length: LDAPSearchLimits.maxResults + 5 }, (_, i) => entry(`u${i}`));
  expect(await listComputers()).toMatchObject({ total: LDAPSearchLimits.maxResults, limited: true });
  expect(await listUsers()).toMatchObject({ total: LDAPSearchLimits.maxResults, limited: true });
});

it('asks for the logon name in the spelling that the parsers read', () => {
  // Samba answers a sorted search with the spelling of the request.
  for (const attributes of [UserAttributes, GroupAttributes]) {
    expect(attributes.filter((name) => name.toLowerCase() === 'samaccountname')).toEqual(['sAMAccountName']);
  }
});

it('finds computers by their operating system', async () => {
  const { fetchProgressive } = await import('@/lib/ldap');
  ad.pausedSearches = 1;
  await listComputers({ search: 'windows 11' });
  const { filter } = vi.mocked(fetchProgressive).mock.lastCall![2];
  expect(filter).toContain('(operatingSystem=*windows*)');
  expect(filter).toContain('(operatingSystem=*11*)');
});

it('does not take Windows Server 2012 R2 for Windows Server 2012', async () => {
  const { fetchProgressive } = await import('@/lib/ldap');
  const found = async (operatingSystem: string) => {
    ad.pausedSearches = 1;
    await listComputers({ operatingSystem });
    const filter = FilterParser.parseString(vi.mocked(fetchProgressive).mock.lastCall![2].filter);
    return ['Windows Server 2012 Standard', 'Windows Server 2012 R2 Standard', 'Windows Server 2016 Standard']
      .filter((name) => filter.matches({ objectClass: 'computer', operatingSystem: name }));
  };
  expect(await found('Windows Server 2012')).toEqual(['Windows Server 2012 Standard']);
  expect(await found('Windows Server 2012 R2')).toEqual(['Windows Server 2012 R2 Standard']);
  const windows8 = async (operatingSystem: string) => {
    ad.pausedSearches = 1;
    await listComputers({ operatingSystem });
    const filter = FilterParser.parseString(vi.mocked(fetchProgressive).mock.lastCall![2].filter);
    return ['Windows 8 Pro', 'Windows 8.1 Pro'].filter((name) => filter.matches({ objectClass: 'computer', operatingSystem: name }));
  };
  expect(await windows8('Windows 8')).toEqual(['Windows 8 Pro']);
  expect(await windows8('Windows 8.1')).toEqual(['Windows 8.1 Pro']);
  // A looser text of an API client still finds both.
  expect(await found('2012')).toHaveLength(2);
});
