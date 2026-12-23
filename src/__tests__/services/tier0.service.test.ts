import { beforeEach, describe, expect, it, vi } from 'vitest';

const ldap = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('@/lib/ldap/client', () => ({
  withLdap: async (operation: (client: unknown) => unknown) => operation({ search: ldap.search }),
}));

import { isTier0Dn } from '@/lib/services/tier0.service';

const ROOT = 'DC=example,DC=com';
const DOMAIN = [21, 1, 2, 3];
const TARGET = `CN=Jane,OU=Staff,${ROOT}`;

function sid(...parts: number[]): Buffer {
  const buffer = Buffer.alloc(8 + parts.length * 4);
  buffer[0] = 1;
  buffer[1] = parts.length;
  buffer[7] = 5;
  parts.forEach((part, i) => buffer.writeUInt32LE(part, 8 + i * 4));
  return buffer;
}

let target: Record<string, unknown>;
let privilegedGroups: { dn: string; objectSid: Buffer }[];
/** DNs and SIDs that are inside a privileged group, directly or nested. */
let nested: string[];

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('LDAP_BASE_DN', ROOT);
  vi.stubEnv('ADMIN_GROUPS', '');
  vi.stubEnv('LDAP_BIND_DN', `CN=svc,OU=Service,${ROOT}`);
  vi.spyOn(console, 'error').mockImplementation(() => {});

  // ldapts returns [] for a requested attribute that is absent.
  target = { dn: TARGET, objectSid: sid(...DOMAIN, 1105), sAMAccountName: 'jane', userPrincipalName: 'jane@example.com', primaryGroupID: '513', adminCount: [], userAccountControl: '512' };
  privilegedGroups = [
    { dn: `CN=Domänen-Admins,CN=Users,${ROOT}`, objectSid: sid(...DOMAIN, 512) },
    { dn: `CN=Administratoren,CN=Builtin,${ROOT}`, objectSid: sid(32, 544) },
  ];
  nested = [];
  ldap.search.mockReset().mockImplementation(async (base: string, options: { scope: string; filter?: string }) => {
    if (options.filter?.includes('1.2.840.113556.1.4.1941')) {
      const hit = nested.some((item) => (options.scope === 'base' ? base === item : options.filter!.includes(`(objectSid=${item})`)));
      return { searchEntries: hit ? [{ dn: base }] : [] };
    }
    if (options.scope === 'sub') return { searchEntries: privilegedGroups };
    if (base.toLowerCase() === ROOT.toLowerCase()) return { searchEntries: [{ dn: ROOT, objectSid: sid(...DOMAIN) }] };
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
