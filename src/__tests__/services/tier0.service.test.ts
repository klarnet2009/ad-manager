import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchRequest } from 'ldapts';

const ldap = vi.hoisted(() => ({ search: vi.fn(), calls: 0 }));
vi.mock('@/lib/ldap/client', () => ({
  // The last argument tells which withLdap call, and so which connection, a search belongs to.
  withLdap: async (operation: (client: unknown) => unknown) => {
    const call = ++ldap.calls;
    return operation({ search: (base: string, options: unknown, control?: unknown) => ldap.search(base, options, control, call) });
  },
}));

import { isTier0Dn } from '@/lib/services/tier0.service';
import { invalidateDirectoryCache } from '@/lib/ldap/list-cache';
import { controllingSids } from '@/lib/ldap/utils';

const ROOT = 'DC=example,DC=com';
const DOMAIN = [21, 1, 2, 3];
const TARGET = `CN=Jane,OU=Staff,${ROOT}`;

/** The SID without its S-1-5- prefix. */
const sidTail = (value: Buffer) =>
  Array.from({ length: value[1] }, (_, i) => value.readUInt32LE(8 + i * 4)).join('-');

function sid(...parts: number[]): Buffer {
  const buffer = Buffer.alloc(8 + parts.length * 4);
  buffer[0] = 1;
  buffer[1] = parts.length;
  buffer[7] = 5;
  parts.forEach((part, i) => buffer.writeUInt32LE(part, 8 + i * 4));
  return buffer;
}

/** A GUID as text to its binary form. */
function guid(text: string): Buffer {
  const [a, b, c, d, e] = text.split('-').map((part) => Buffer.from(part, 'hex'));
  return Buffer.concat([a.reverse(), b.reverse(), c.reverse(), d, e]);
}

interface Ace {
  mask: number;
  type?: number;
  flags?: number;
  object?: string;
  inherited?: string;
}

const INHERIT_ONLY = 0x0a; // with CONTAINER_INHERIT
const INHERITED = 0x12;
const USER_CLASS = 'bf967aba-0de6-11d0-a285-00aa003049e2';
const GET_CHANGES = '1131f6aa-9c07-11d1-f79f-00c04fc2dcd2';
const GET_CHANGES_ALL = '1131f6ad-9c07-11d1-f79f-00c04fc2dcd2';
const RESET_PASSWORD = '00299570-246d-11d0-a768-00aa006e0529';

function ace({ mask, type, flags = 0, object, inherited }: Ace, trustee: Buffer): Buffer {
  const isObjectAce = object !== undefined || inherited !== undefined;
  const present = Buffer.alloc(isObjectAce ? 4 : 0);
  if (isObjectAce) present.writeUInt32LE((object ? 1 : 0) | (inherited ? 2 : 0));
  const body = Buffer.concat([
    present,
    object ? guid(object) : Buffer.alloc(0),
    inherited ? guid(inherited) : Buffer.alloc(0),
    trustee,
  ]);
  const header = Buffer.alloc(8);
  header[0] = type ?? (isObjectAce ? 5 : 0);
  header[1] = flags;
  header.writeUInt16LE(8 + body.length, 2);
  header.writeUInt32LE(mask, 4);
  return Buffer.concat([header, body]);
}

function descriptor(...aces: Buffer[]): Buffer {
  const owner = sid(32, 544);
  const header = Buffer.alloc(20);
  header[0] = 1;
  header.writeUInt16LE(0x8004, 2);
  header.writeUInt32LE(20, 4);
  header.writeUInt32LE(20 + owner.length, 16);
  const acl = Buffer.alloc(8);
  acl[0] = 4;
  acl.writeUInt16LE(8 + Buffer.concat(aces).length, 2);
  acl.writeUInt16LE(aces.length, 4);
  return Buffer.concat([header, owner, acl, ...aces]);
}

let rootDescriptor: Buffer | [];
let target: Record<string, unknown>;
let privilegedGroups: { dn: string; objectSid: Buffer }[];
/** DNs and SIDs that are inside a privileged group, directly or nested. */
let nested: string[];
/** Groups that contain the target, directly or nested. */
let memberOf: string[];

beforeEach(() => {
  vi.unstubAllEnvs();
  invalidateDirectoryCache();
  vi.stubEnv('LDAP_BASE_DN', ROOT);
  vi.stubEnv('ADMIN_GROUPS', '');
  vi.stubEnv('LDAP_BIND_DN', `CN=svc,OU=Service,${ROOT}`);
  vi.spyOn(console, 'error').mockImplementation(() => {});

  // ldapts returns [] for a requested attribute that is absent.
  target = { dn: TARGET, objectSid: sid(...DOMAIN, 1105), sAMAccountName: 'jane', userPrincipalName: 'jane@example.com', primaryGroupID: '513', adminCount: [], userAccountControl: '512', 'msDS-AllowedToDelegateTo': [] };
  rootDescriptor = descriptor(ace({ mask: 0x20094 }, sid(11)));
  privilegedGroups = [
    { dn: `CN=Domänen-Admins,CN=Users,${ROOT}`, objectSid: sid(...DOMAIN, 512) },
    { dn: `CN=Administratoren,CN=Builtin,${ROOT}`, objectSid: sid(32, 544) },
  ];
  nested = [];
  memberOf = [];
  ldap.search.mockReset().mockImplementation(async (base: string, options: { scope: string; filter?: string }) => {
    if (options.filter?.includes('1.2.840.113556.1.4.1941')) {
      const hit = memberOf.some((group) => base === TARGET && options.filter!.includes(`:=${group})`)) || nested.some((item) => (options.scope === 'base' ? base === item : options.filter!.includes(`(objectSid=${item})`)));
      return { searchEntries: hit ? [{ dn: base }] : [] };
    }
    if (options.scope === 'sub') {
      return { searchEntries: privilegedGroups.filter((group) => options.filter!.includes(`(objectSid=S-1-5-${sidTail(group.objectSid)})`)) };
    }
    if (base.toLowerCase() === ROOT.toLowerCase()) return { searchEntries: [{ dn: ROOT, objectSid: sid(...DOMAIN), nTSecurityDescriptor: rootDescriptor }] };
    return { searchEntries: [target] };
  });
});

describe('isTier0Dn', () => {
  it('is false for an ordinary user', async () => {
    expect(await isTier0Dn(TARGET)).toBe(false);
  });

  it.each([
    ['adminCount', { adminCount: '1' }],
    ['the renamed built-in Administrator', { objectSid: sid(...DOMAIN, 500) }],
    ['krbtgt', { objectSid: sid(...DOMAIN, 502) }],
    ['a renamed Domain Admins group itself', { objectSid: sid(...DOMAIN, 512) }],
    ['the built-in Administrators group itself', { objectSid: sid(32, 544) }],
    ['Domain Admins as primary group', { primaryGroupID: '512' }],
    ['a domain controller', { userAccountControl: '532480' }],
    ['a read-only domain controller', { userAccountControl: String(0x4000000 | 0x1000) }],
    ['an account trusted for delegation', { userAccountControl: String(512 | 0x80000) }],
    ['an account trusted to act as any user', { userAccountControl: String(512 | 0x1000000) }],
    ['an account with constrained delegation', { 'msDS-AllowedToDelegateTo': ['ldap/dc1.example.com'] }],
    ['an object without a readable SID', { objectSid: [] }],
  ])('is true for %s', async (_name, change) => {
    Object.assign(target, change);
    expect(await isTier0Dn(TARGET)).toBe(true);
  });

  it('is true for nested membership, also through the primary group', async () => {
    nested = [TARGET];
    expect(await isTier0Dn(TARGET)).toBe(true);

    nested = ['S-1-5-21-1-2-3-513'];
    expect(await isTier0Dn(TARGET)).toBe(true);
  });

  it('is true for a member of Cert Publishers', async () => {
    const publishers = `CN=Cert Publishers,CN=Users,${ROOT}`;
    privilegedGroups.push({ dn: publishers, objectSid: sid(...DOMAIN, 517) });
    memberOf = [publishers];
    expect(await isTier0Dn(TARGET)).toBe(true);
  });

  it.each(['CN=JANE, OU=Staff, DC=example, DC=com', 'jane@example.com', 'EXAMPLE\\Jane'])(
    'is true for the LDAP bind account written as %s',
    async (bind) => {
      vi.stubEnv('LDAP_BIND_DN', bind);
      expect(await isTier0Dn(TARGET)).toBe(true);
    }
  );

  it('looks up the admin groups of this app by name, DN and SID', async () => {
    vi.stubEnv('ADMIN_GROUPS', `App Admins;CN=Ops (IT),OU=Groups,${ROOT};S-1-5-21-1-2-3-2000`);
    await isTier0Dn(TARGET);
    const filter = ldap.search.mock.calls.find(([, options]) => options.scope === 'sub')![1].filter;
    expect(filter).toContain('(cn=App Admins)');
    expect(filter).toContain(`(distinguishedName=CN=Ops \\28IT\\29,OU=Groups,${ROOT})`);
    expect(filter).toContain('(objectSid=S-1-5-21-1-2-3-2000)');
  });

  it('fails closed', async () => {
    privilegedGroups = [];
    expect(await isTier0Dn(TARGET)).toBe(true);

    ldap.search.mockRejectedValue(new Error('timeout'));
    expect(await isTier0Dn(TARGET)).toBe(true);
  });
});

describe('isTier0Dn with rights on the domain root', () => {
  const grant = { mask: 0x100, object: GET_CHANGES_ALL };

  it('is true for an account that is named itself', async () => {
    rootDescriptor = descriptor(ace(grant, sid(...DOMAIN, 1105)));
    expect(await isTier0Dn(TARGET)).toBe(true);
  });

  it('is true for a member of a group that is named, and false for others', async () => {
    const exchange = `CN=Exchange Windows Permissions,OU=Exchange,${ROOT}`;
    rootDescriptor = descriptor(ace({ mask: 0x40000 }, sid(...DOMAIN, 1301)));
    privilegedGroups.push({ dn: exchange, objectSid: sid(...DOMAIN, 1301) });
    expect(await isTier0Dn(TARGET)).toBe(false);

    memberOf = [exchange];
    expect(await isTier0Dn(TARGET)).toBe(true);
  });

  it('does not count a right that everyone has', async () => {
    const broad = [sid(...DOMAIN, 513), sid(...DOMAIN, 515), sid(32, 545), sid(32, 554), sid(11)];
    rootDescriptor = descriptor(...broad.map((trustee) => ace({ mask: 0xf01ff }, trustee)));
    // Domain Users is the primary group of the target.
    privilegedGroups.push({ dn: `CN=Domain Users,CN=Users,${ROOT}`, objectSid: sid(...DOMAIN, 513) });
    expect(await isTier0Dn(TARGET)).toBe(false);
  });

  it('asks for owner, group and DACL only, and once for several checks', async () => {
    await isTier0Dn(TARGET);
    await isTier0Dn(TARGET);
    const reads = ldap.search.mock.calls.filter(([base, options]) => base === ROOT && options.scope === 'base');
    expect(reads).toHaveLength(1);
    const request = new SearchRequest({ messageId: 1, filter: '(cn=x)' as never, controls: [reads[0][2]] } as never);
    request.writeMessage = () => {};
    expect(request.write().toString('hex')).toContain(
      Buffer.from('1.2.840.113556.1.4.801').toString('hex') + '0101ff' + '04053003020107'
    );
  });

  it('reads the domain root apart from the checks that wait for it', async () => {
    expect(await Promise.all([isTier0Dn(TARGET), isTier0Dn(TARGET)])).toEqual([false, false]);
    const callsOf = (root: boolean) => new Set(ldap.search.mock.calls
      .filter(([base, options]) => (base === ROOT && options.scope === 'base') === root)
      .map(([, , , call]) => call));
    expect(callsOf(true).size).toBe(1);
    expect(callsOf(false).size).toBe(2);
    expect([...callsOf(false)]).not.toContain([...callsOf(true)][0]);
  });

  it('is true for everyone when the permissions are damaged', async () => {
    rootDescriptor = descriptor(ace(grant, sid(...DOMAIN, 1301))).subarray(0, -2);
    expect(await isTier0Dn(TARGET)).toBe(true);
  });

  it('keeps the other checks, with one warning, when the bind account may not read permissions', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    rootDescriptor = [];
    expect(await isTier0Dn(TARGET)).toBe(false);
    invalidateDirectoryCache();
    target.primaryGroupID = '512';
    expect(await isTier0Dn(TARGET)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('cannot read the permissions');
  });
});

describe('controllingSids', () => {
  const WHO = 'S-1-5-21-1-2-3-1301';
  const names = (change: Ace) => controllingSids(descriptor(ace(change, sid(...DOMAIN, 1301)))).includes(WHO);

  it.each<[string, Ace]>([
    ['GENERIC_ALL', { mask: 0x10000000 }],
    ['full control in mapped form', { mask: 0xf01ff }],
    ['GENERIC_WRITE', { mask: 0x40000000 }],
    ['WRITE_DAC', { mask: 0x40000 }],
    ['WRITE_OWNER', { mask: 0x80000 }],
    ['writing all properties', { mask: 0x20 }],
    ['all extended rights', { mask: 0x100 }],
    ['Get-Changes-All', { mask: 0x100, object: GET_CHANGES_ALL }],
    ['an inherited entry', { mask: 0x40000, flags: INHERITED }],
    ['full control of everything below the root', { mask: 0xf01ff, flags: INHERIT_ONLY }],
    ['an entry for users that also applies to the root', { mask: 0x40000, flags: 0x02, inherited: USER_CLASS }],
    ['a conditional entry', { mask: 0x40000, type: 9 }],
  ])('counts %s', (_name, change) => {
    expect(names(change)).toBe(true);
  });

  it.each<[string, Ace]>([
    ['reading', { mask: 0x20094 }],
    ['Get-Changes alone', { mask: 0x100, object: GET_CHANGES }],
    ['resetting passwords', { mask: 0x100, object: RESET_PASSWORD }],
    ['writing one property', { mask: 0x20, object: '5b47d60f-6090-40b2-9f37-2a4de88f3063' }],
    ['full control of users below the root', { mask: 0xf01ff, flags: INHERIT_ONLY, inherited: USER_CLASS }],
    ['a deny entry', { mask: 0xf01ff, type: 1 }],
    ['an object deny entry', { mask: 0x100, type: 6, object: GET_CHANGES_ALL }],
  ])('does not count %s', (_name, change) => {
    expect(names(change)).toBe(false);
  });

  it('reads a descriptor made by Windows', () => {
    // The usual entries of a domain root, and delegations: Get-Changes (1301), Get-Changes-All (1302),
    // user attributes and passwords (1303), WRITE_DAC for users without INHERIT_ONLY (1304).
    const binary = Buffer.from(
      'AQAEhBQAAAAkAAAAAAAAADQAAAABAgAAAAAABSAAAAAgAgAAAQIAAAAAAAUgAAAAIAIAAAQASAMUAAAABQo8ABAAAAADAAAAAEIW' +
      'TMAg0BGnaACqAG4FKRTMKEg3FLxFmwetbwFeXygBAgAAAAAABSAAAAAqAgAABQA4AAABAAABAAAArfYxEQec0RH3nwDAT8Lc0gEF' +
      'AAAAAAAFFQAAAAEAAAACAAAAAwAAAAQCAAAFACwAAAEAAAEAAACt9jERB5zREfefAMBPwtzSAQIAAAAAAAUgAAAAIAIAAAUAOAAA' +
      'AQAAAQAAAKr2MREHnNER958AwE/C3NIBBQAAAAAABRUAAAABAAAAAgAAAAMAAADyAQAABQA4AAABAAABAAAAqvYxEQec0RH3nwDA' +
      'T8Lc0gEFAAAAAAAFFQAAAAEAAAACAAAAAwAAABUFAAAFADgAAAEAAAEAAACt9jERB5zREfefAMBPwtzSAQUAAAAAAAUVAAAAAQAA' +
      'AAIAAAADAAAAFgUAAAUAKAAAAQAAAQAAAJw2DyjHZ45DrpgdRvPG9UEBAQAAAAAABQsAAAAFAjgAMAAAAAEAAAAP1kdbkGCyQJ83' +
      'Kk3ojzBjAQUAAAAAAAUVAAAAAQAAAAIAAAADAAAADgIAAAUKOAAwAQAAAgAAALp6lr/mDdARooUAqgAwSeIBBQAAAAAABRUAAAAB' +
      'AAAAAgAAAAMAAAAXBQAABQI4AAAABAACAAAAunqWv+YN0BGihQCqADBJ4gEFAAAAAAAFFQAAAAEAAAACAAAAAwAAABgFAAAFCjgA' +
      'IAAAAAMAAACTexvqSF7VRrxsTfT9p4o1hnqWv+YN0BGihQCqADBJ4gEBAAAAAAAFCgAAAAUaKAAwAAAAAQAAAN5H5pFv2XBLlVfW' +
      'P/TzzNgBAQAAAAAABQoAAAAAABgAEAACAAECAAAAAAAFIAAAACoCAAAAABQAlAACAAEBAAAAAAAFCwAAAAAAJAC9AQ4AAQUAAAAA' +
      'AAUVAAAAAQAAAAIAAAADAAAAAAIAAAACJAD/AQ8AAQUAAAAAAAUVAAAAAQAAAAIAAAADAAAABwIAAAACGAC9AQ8AAQIAAAAAAAUg' +
      'AAAAIAIAAAAAFAD/AQ8AAQEAAAAAAAUSAAAAAAAUABAAAAABAQAAAAAAAQAAAAAAABQAlAACAAEBAAAAAAAFCQAAAA==',
      'base64'
    );
    const domain = 'S-1-5-21-1-2-3';
    expect(controllingSids(binary).sort()).toEqual(
      ['S-1-5-18', 'S-1-5-32-544', `${domain}-512`, `${domain}-516`, `${domain}-519`, `${domain}-1302`, `${domain}-1304`].sort()
    );
    for (let length = 0; length < binary.length; length++) {
      expect(() => controllingSids(binary.subarray(0, length)), `cut to ${length} bytes`).toThrow();
    }
  });

  it('throws on damaged input', () => {
    const good = descriptor(ace({ mask: 0x40000 }, sid(...DOMAIN, 1301)));
    const damaged = (change: (copy: Buffer) => void) => {
      const copy = Buffer.from(good);
      change(copy);
      return () => controllingSids(copy);
    };
    const dacl = good.readUInt32LE(16);
    expect(damaged((copy) => copy.writeUInt32LE(0, 16))).toThrow(); // no DACL
    expect(damaged((copy) => copy.writeUInt32LE(0xfffffff0, 4))).toThrow(); // owner outside
    expect(damaged((copy) => copy.writeUInt16LE(2, dacl + 4))).toThrow(); // more entries than there are
    expect(damaged((copy) => copy.writeUInt16LE(0, dacl + 8 + 2))).toThrow(); // entry without a size
    expect(damaged((copy) => copy.writeUInt8(200, dacl + 8 + 8 + 1))).toThrow(); // SID longer than its entry
  });
});
