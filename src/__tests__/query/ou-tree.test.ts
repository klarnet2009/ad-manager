import { describe, expect, it } from 'vitest';
import { buildOuTree, containerPath } from '@/lib/query/ou-tree';
import { matchesId, toComputerRow, toGroupRow, toOuRow } from '@/lib/types/dto';

const BASE = 'DC=example,DC=com';

describe('buildOuTree', () => {
  it('nests by DN without regard to case or commas in names, and keeps an OU without a visible parent', () => {
    const ous = [`OU=Sales,ou=staff,${BASE}`, `OU=Staff,${BASE}`, `OU=Riga\\, West,OU=Staff,${BASE}`, `OU=Lost,OU=Hidden,${BASE}`].map((dn) =>
      toOuRow({ dn, name: dn.slice(3, 8) })
    );
    const root = buildOuTree(ous, BASE);
    expect(root).toMatchObject({ id: BASE, name: 'example.com', type: 'domain' });
    expect(root.children.map((node) => node.name)).toEqual(['Lost,', 'Staff']);
    expect(root.children[1].children.map((node) => node.name)).toEqual(['Riga\\', 'Sales']);
  });
});

describe('containerPath', () => {
  it('reads from the top down', () => {
    expect(containerPath(`OU=Riga\\, West,OU=Staff,${BASE}`)).toBe('Staff / Riga, West');
    expect(containerPath(`CN=Users,${BASE}`)).toBe('Users');
    expect(containerPath(BASE)).toBe('example.com');
  });
});

describe('rows', () => {
  it('tells the kinds of groups and computers apart', () => {
    expect(toGroupRow({ dn: 'x', groupType: -2147483640, member: ['a'], memberIsPartial: true })).toMatchObject({
      groupType: 'Security',
      groupScope: 'Universal',
      memberCount: 1,
      membersArePartial: true,
    });
    const kind = (userAccountControl: number, operatingSystem: string) => toComputerRow({ dn: 'x', userAccountControl, operatingSystem }).kind;
    expect([kind(532480, 'Windows Server 2022'), kind(4096, 'Windows Server 2022'), kind(4096, 'Windows 11')]).toEqual(['dc', 'server', 'workstation']);
  });

  it('finds the open row by DN or by logon name', () => {
    const row = { dn: `CN=Ann,${BASE}`, samAccountName: 'a.ann' };
    expect(matchesId(row, 'A.Ann')).toBe(true);
    expect(matchesId(row, `cn=ann, dc=example,dc=com`)).toBe(true);
    expect(matchesId(row, null)).toBe(false);
    expect(matchesId(row, 'ann')).toBe(false);
  });
});
