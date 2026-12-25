/**
 * Group Service Tests
 * Unit tests for group service functions
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { AlreadyExistsError, NoSuchObjectError, UnavailableCriticalExtensionError, UnwillingToPerformError, type ServerSideSortingRequestControl } from 'ldapts';

type LdapCallback = (client: any) => any;
import { GroupType, GroupScope } from '@/lib/types/group';
import {
  listGroups,
  getGroup,
  createGroup,
  deleteGroup,
  addMember,
  removeMember,
  getGroupMembers,
} from '@/lib/services/group.service';

vi.mock('@/lib/ldap', () => ({
  withLdap: vi.fn(),
  fetchProgressive: vi.fn().mockRejectedValue(new Error('progressive search disabled in unit tests')),
  getCachedList: vi.fn((_key: string, loader: () => Promise<unknown>) => loader()),
  countEntries: vi.fn(),
}));


const mockGroup = {
  dn: 'CN=Test Group,OU=Groups,DC=example,DC=com',
  cn: 'Test Group',
  sAMAccountName: 'testgroup',
  description: 'Test description',
  groupType: -2147483646,
  member: ['CN=User1,OU=Users,DC=example,DC=com'],
  memberOf: ['CN=Domain Users,CN=Users,DC=example,DC=com'],
};

describe('Group Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('listGroups', () => {
    it('should return paginated groups', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [mockGroup],
          }),
        });
      });

      const result = await listGroups({ page: 1, pageSize: 10 });

      expect(result).toHaveProperty('items');
      expect(result).toHaveProperty('total');
      expect(result).toHaveProperty('page');
      expect(result).toHaveProperty('pageSize');
      expect(result.items).toHaveLength(1);
    });

    it('should filter by search term', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [mockGroup],
          }),
        });
      });

      const result = await listGroups({ search: 'Test' });

      expect(result.items).toHaveLength(1);
      expect(withLdap).toHaveBeenCalled();
    });


  });

  describe('groups with members that AD does not list', () => {
    const sid = (rid: number) => {
      const bytes = Buffer.from('010500000000000515000000d3a1b2c4e5f60718293a4b5c00000000', 'hex');
      bytes.writeUInt32LE(rid, bytes.length - 4);
      return bytes;
    };
    it.each([
      ['Domain Users', 513, true],
      ['Domain Controllers', 516, true],
      ['Domain Admins', 512, undefined],
      ['Sales', 1537, undefined],
    ])('%s', async (cn, rid, expected) => {
      const { parseGroupEntry } = await import('@/lib/ldap/queries');
      expect(parseGroupEntry({ cn, objectSid: sid(rid) }).hasPrimaryMembers).toBe(expected);
      // As extractEntryData hands it over: decoded as text.
      expect(parseGroupEntry({ cn, objectSid: sid(rid).toString('utf8') }).hasPrimaryMembers).toBe(expected);
    });
  });

  describe('listGroups in the order that the directory cannot give', () => {
    const list = async (sortBy: string) => {
      const { withLdap } = await import('@/lib/ldap');
      const entry = (cn: string, members: number) => ({ dn: `CN=${cn},DC=example,DC=com`, cn, groupType: '2', member: Array(members).fill('CN=x') });
      (withLdap as any).mockImplementation((callback: LdapCallback) =>
        callback({
          search: async (_base: string, _options: object, control?: ServerSideSortingRequestControl) => {
            if (control) throw new UnavailableCriticalExtensionError();
            return { searchEntries: [entry('B', 9), entry('C', 100), entry('A', 10)] };
          },
        }));
      const { items } = await listGroups({ sortBy, search: sortBy });
      return items.map((group) => group.cn);
    };

    it('sorts members as numbers', async () => {
      expect(await list('memberCount')).toEqual(['B', 'A', 'C']);
    });

    it('sorts by name also without the sorted search', async () => {
      expect(await list('name')).toEqual(['A', 'B', 'C']);
    });
  });

  describe('getGroup', () => {
    it('should return group by DN', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [mockGroup],
          }),
        });
      });

      const result = await getGroup(mockGroup.dn);

      expect(result.dn).toBe(mockGroup.dn);
      expect(result.cn).toBe(mockGroup.cn);
    });

    it('should throw error if group not found', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [],
          }),
        });
      });

      await expect(getGroup('CN=Nonexistent,OU=Groups,DC=example,DC=com'))
        .rejects.toThrow('Group not found');
    });
  });

  describe('getGroup with more than 1500 members', () => {
    it('reads every range', async () => {
      const { withLdap } = await import('@/lib/ldap');
      const all = Array.from({ length: 3001 }, (_, i) => `CN=User${i},OU=Users,DC=example,DC=com`);
      const search = vi.fn(async (dn: string, options: { attributes: string[] }) => {
        const requested = options.attributes.find((name) => name.startsWith('member;range='));
        const start = requested ? Number(/=(\d+)/.exec(requested)![1]) : 0;
        const part = all.slice(start, start + 1500);
        const end = start + part.length >= all.length ? '*' : start + part.length - 1;
        return {
          searchEntries: [{
            dn,
            cn: 'Test Group',
            // ldapts gives a single value as a string and adds requested keys that are absent as [].
            [`member;range=${start}-${end}`]: part.length === 1 ? part[0] : part,
            ...(requested && end !== '*' ? { [requested]: [] } : { member: [] }),
          }],
        };
      });
      (withLdap as any).mockImplementation((callback: LdapCallback) => callback({ search }));

      const group = await getGroup(mockGroup.dn);

      expect(group.member).toEqual(all);
      expect(group.memberIsPartial).toBeUndefined();
      expect(search.mock.calls.filter(([dn]) => dn === mockGroup.dn)).toHaveLength(3);
    });
  });

  it('marks a list row that holds only the first part of the members, with one search for the list', async () => {
    const { withLdap } = await import('@/lib/ldap');
    const members = (count: number) => Array.from({ length: count }, (_, i) => `CN=User${i},DC=example,DC=com`);
    // ldapts adds the requested key as [] when AD answers with a range.
    const search = vi.fn().mockResolvedValue({
      searchEntries: [
        { dn: 'CN=A,DC=example,DC=com', cn: 'A', member: [], 'member;range=0-1499': members(1500) },
        { dn: 'CN=B,DC=example,DC=com', cn: 'B', member: [], 'member;range=0-*': members(3) },
        { dn: 'CN=C,DC=example,DC=com', cn: 'C', member: members(2) },
      ],
    });
    (withLdap as any).mockImplementation((callback: LdapCallback) => callback({ search }));

    const { items } = await listGroups();

    expect(items.map((group) => [group.member.length, group.memberIsPartial])).toEqual([[1500, true], [3, undefined], [2, undefined]]);
    // The other search looks for primary groups, once for the whole list.
    expect(search.mock.calls.map(([, { filter }]) => filter.includes('primaryGroupID'))).toEqual([false, true]);
  });

  describe('createGroup', () => {
    it('should create group with valid input', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          add: vi.fn().mockResolvedValue(undefined),
          search: vi.fn().mockResolvedValue({
            searchEntries: [mockGroup],
          }),
        });
      });

      await createGroup({
        samAccountName: 'newgroup',
        cn: 'New Group',
        groupType: GroupType.SECURITY_GLOBAL,
        groupScope: GroupScope.GLOBAL,
      });

      expect(withLdap).toHaveBeenCalled();
    });

    it('reports a created group as created when it cannot be read back', async () => {
      const { withLdap } = await import('@/lib/ldap');
      (withLdap as any).mockImplementation((callback: LdapCallback) => callback({
        add: vi.fn().mockResolvedValue(undefined),
        search: vi.fn().mockRejectedValue(new Error('socket hang up')),
      }));

      await expect(createGroup({
        samAccountName: 'newgroup',
        cn: 'newgroup',
        description: 'Team',
        groupType: GroupType.SECURITY_GLOBAL,
        groupScope: GroupScope.GLOBAL,
      })).resolves.toMatchObject({
        dn: 'CN=newgroup,CN=Users,DC=example,DC=com',
        samAccountName: 'newgroup',
        description: 'Team',
        groupType: GroupType.SECURITY_GLOBAL,
        warnings: [expect.stringContaining('could not be read back')],
      });
    });

    it.each(['bad/name', 'a,b', ' leading', 'trailing.', 'x'.repeat(65), ''])('rejects the name "%s"', async (name) => {
      await expect(createGroup({
        samAccountName: name,
        cn: name,
        groupType: GroupType.SECURITY_GLOBAL,
        groupScope: GroupScope.GLOBAL,
      })).rejects.toThrow('Invalid group name');
    });

    it('accepts a name with spaces and more than 20 characters', async () => {
      const { withLdap } = await import('@/lib/ldap');
      const add = vi.fn().mockResolvedValue(undefined);
      (withLdap as any).mockImplementation((callback: LdapCallback) =>
        callback({ add, search: vi.fn().mockResolvedValue({ searchEntries: [mockGroup] }) }));
      const name = 'Finance Department Approvers';

      await createGroup({
        samAccountName: name,
        cn: name,
        groupType: GroupType.SECURITY_GLOBAL,
        groupScope: GroupScope.GLOBAL,
      });

      expect(add).toHaveBeenCalledWith(`CN=${name},CN=Users,DC=example,DC=com`, expect.objectContaining({ sAMAccountName: name }));

      await createGroup({ samAccountName: name, cn: name, groupType: GroupType.SECURITY_GLOBAL, groupScope: GroupScope.GLOBAL, ou: 'OU=Groups,DC=example,DC=com' });
      expect(add).toHaveBeenLastCalledWith(`CN=${name},OU=Groups,DC=example,DC=com`, expect.anything());
    });
  });

  describe('deleteGroup', () => {
    it('should delete group', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          del: vi.fn().mockResolvedValue(undefined),
        });
      });

      await deleteGroup(mockGroup.dn);

      expect(withLdap).toHaveBeenCalled();
    });
  });

  describe('deleteGroup that the server refuses', () => {
    const refuse = async (refusal: Error, answer: { token?: string; accounts?: number; fails?: boolean }) => {
      const { withLdap } = await import('@/lib/ldap');
      const search = vi.fn(async (_base: string, { filter }: { filter?: string }) => {
        if (answer.fails) throw new UnwillingToPerformError('no');
        if (!filter) return { searchEntries: [{ dn: mockGroup.dn, primaryGroupToken: answer.token ?? '1104' }] };
        return { searchEntries: filter === '(primaryGroupID=1104)' ? Array(answer.accounts ?? 0).fill({ dn: 'CN=u' }) : [] };
      });
      (withLdap as any).mockImplementation((callback: LdapCallback) => callback({ del: vi.fn().mockRejectedValue(refusal), search }));
      return search;
    };

    it('says that accounts have it as their primary group, whatever the server said', async () => {
      for (const refusal of [new AlreadyExistsError('exists'), new UnwillingToPerformError('no')]) {
        await refuse(refusal, { accounts: 1 });
        await expect(deleteGroup(mockGroup.dn)).rejects.toMatchObject({
          code: 'refused',
          message: 'Accounts have this group as their primary group. Give them another primary group first',
        });
      }
    });

    it('keeps the reason of the server when no account has it, or when that cannot be read', async () => {
      await refuse(new UnwillingToPerformError('no'), {});
      await expect(deleteGroup(mockGroup.dn)).rejects.toThrow('refused to perform');
      await refuse(new UnwillingToPerformError('no'), { accounts: 1, fails: true });
      await expect(deleteGroup(mockGroup.dn)).rejects.toThrow('refused to perform');
    });

    it('reads nothing after a lost connection, whose result is unknown', async () => {
      const search = await refuse(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }), { accounts: 1 });
      await expect(deleteGroup(mockGroup.dn)).rejects.toThrow();
      expect(search).not.toHaveBeenCalled();
    });
  });

  describe('addMember', () => {
    it('should add member to group', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          modify: vi.fn().mockResolvedValue(undefined),
        });
      });

      await addMember(mockGroup.dn, 'CN=User1,OU=Users,DC=example,DC=com');

      expect(withLdap).toHaveBeenCalled();
    });
  });

  describe('removeMember', () => {
    it('should remove member from group', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          modify: vi.fn().mockResolvedValue(undefined),
        });
      });

      await removeMember(mockGroup.dn, 'CN=User1,OU=Users,DC=example,DC=com');

      expect(withLdap).toHaveBeenCalled();
    });
  });

  it('counts a membership that already is as wanted as success, but no other refusal', async () => {
    const { withLdap } = await import('@/lib/ldap');
    const modify = vi.fn();
    (withLdap as any).mockImplementation((callback: LdapCallback) => callback({ modify }));
    const user = 'CN=User1,OU=Users,DC=example,DC=com';
    const isMember = new AlreadyExistsError('00000562: UpdErr: DSID-031A11E2, problem 6005 (ENTRY_EXISTS), data 0');
    const isNoMember = new UnwillingToPerformError('00000561: SvcErr: DSID-031A1236, problem 5003 (WILL_NOT_PERFORM), data 0');

    modify.mockRejectedValue(isMember);
    await expect(addMember(mockGroup.dn, user)).resolves.toBeUndefined();
    await expect(removeMember(mockGroup.dn, user)).rejects.toThrow();

    modify.mockRejectedValue(isNoMember);
    await expect(removeMember(mockGroup.dn, user)).resolves.toBeUndefined();
    await expect(addMember(mockGroup.dn, user)).rejects.toThrow();
  });

  describe('on a server with other error codes', () => {
    const group = 'CN=Sales,OU=Groups,DC=example,DC=com';
    const jane = 'CN=Jane (1),OU=Users,DC=example,DC=com';
    const sid = Buffer.from('010500000000000515000000010000000200000003000000' + '50040000', 'hex'); // RID 1104
    const useMembership = async (refusal: Error, state: { member?: boolean; primaryGroupID?: string; gone?: boolean }) => {
      const { withLdap } = await import('@/lib/ldap');
      const search = vi.fn(async (dn: string, { filter = '' }: { filter?: string }) => {
        if (filter.startsWith('(member=')) return { searchEntries: state.member ? [{ dn }] : [] };
        if (dn === group) return { searchEntries: [{ dn, objectSid: sid }] };
        if (state.gone) throw new NoSuchObjectError();
        return { searchEntries: [{ dn, primaryGroupID: state.primaryGroupID ?? '513' }] };
      });
      (withLdap as any).mockImplementation((callback: LdapCallback) => callback({ modify: vi.fn().mockRejectedValue(refusal), search }));
      return search;
    };

    it('a member that is already gone counts as removed', async () => {
      const search = await useMembership(new UnwillingToPerformError('not a member'), {});
      await expect(removeMember(group, jane)).resolves.toBeUndefined();
      expect(search).toHaveBeenCalledWith(group, expect.objectContaining({ filter: '(member=CN=Jane \\281\\29,OU=Users,DC=example,DC=com)' }));
      await useMembership(new NoSuchObjectError(), { gone: true });
      await expect(removeMember(group, jane)).resolves.toBeUndefined();
    });

    it('a member that is still there does not', async () => {
      await useMembership(new UnwillingToPerformError('protected'), { member: true });
      await expect(removeMember(group, jane)).rejects.toThrow('refused to perform');
      await useMembership(new NoSuchObjectError(), { gone: true });
      await expect(addMember(group, jane)).rejects.toThrow('not found');
    });

    it('an account that belongs to the group by its primary group is named', async () => {
      await useMembership(new AlreadyExistsError('exists'), { primaryGroupID: '1104' });
      await expect(addMember(group, jane)).rejects.toMatchObject({ code: 'refused', message: expect.stringMatching(/^Jane \(1\) is already a member: .*primary group/) });
      await useMembership(new UnwillingToPerformError('no'), { primaryGroupID: '1104' });
      await expect(removeMember(group, jane)).rejects.toThrow('This is the primary group of Jane (1)');
    });

    it('nothing is read after a lost connection, whose result is unknown', async () => {
      const search = await useMembership(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }), {});
      await expect(removeMember(group, jane)).rejects.toThrow();
      expect(search).not.toHaveBeenCalled();
    });
  });

  it('marks an ordinary group that is the primary group of an account, in the list and on its own', async () => {
    const { withLdap } = await import('@/lib/ldap');
    const domainSid = Buffer.from('010400000000000515000000010000000200000003000000', 'hex');
    const search = vi.fn(async (base: string, { filter = '', scope }: { filter?: string; scope: string }) => {
      if (filter.includes('(primaryGroupID=*)')) return { searchEntries: [{ dn: 'CN=u', primaryGroupID: '1104' }, { dn: 'CN=v', primaryGroupID: '1104' }] };
      if (filter.includes('objectSid=')) return { searchEntries: filter === '(|(objectSid=S-1-5-21-1-2-3-1104))' ? [{ dn: mockGroup.dn }] : [] };
      if (base === 'DC=example,DC=com' && scope === 'base') return { searchEntries: [{ dn: base, objectSid: domainSid }] };
      return { searchEntries: scope === 'base' ? [mockGroup] : [mockGroup, { ...mockGroup, dn: 'CN=Other,DC=example,DC=com', cn: 'Other' }] };
    });
    (withLdap as any).mockImplementation((callback: LdapCallback) => callback({ search }));

    expect((await listGroups()).items.map((group) => [group.cn, group.hasPrimaryMembers])).toEqual([['Test Group', true], ['Other', undefined]]);
    expect((await getGroup(mockGroup.dn)).hasPrimaryMembers).toBe(true);

    // A group stays readable when the accounts cannot be searched.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const answer = search.getMockImplementation()!;
    search.mockImplementation(async (base, options) => {
      if (options.filter?.includes('primaryGroupID')) throw new UnwillingToPerformError('no');
      return answer(base, options);
    });
    expect((await getGroup(mockGroup.dn)).hasPrimaryMembers).toBeUndefined();
  });

  describe('getGroupMembers', () => {
    it('should return group members with correct types and samAccountNames', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      const mockMemberUser = {
        dn: 'CN=User1,OU=Users,DC=example,DC=com',
        cn: 'User1',
        sAMAccountName: 'user1',
        objectClass: ['top', 'person', 'organizationalPerson', 'user'],
        displayName: 'User One',
        mail: 'user1@example.com',
      };

      const mockMemberComputer = {
        dn: 'CN=Comp1,OU=Computers,DC=example,DC=com',
        cn: 'Comp1',
        sAMAccountName: 'comp1$',
        objectClass: ['top', 'person', 'organizationalPerson', 'user', 'computer'],
        displayName: 'Computer One',
      };

      const foreignMember = 'CN=S-1-5-21-1-2-3-1104,CN=ForeignSecurityPrincipals,DC=example,DC=com';
      const search = vi.fn(async (_base: string, options: { filter?: string }) => ({
        searchEntries: options.filter
          ? [mockMemberComputer, mockMemberUser]
          : [{ ...mockGroup, member: [mockMemberUser.dn, mockMemberComputer.dn, foreignMember] }],
      }));
      (withLdap as any).mockImplementation((callback: LdapCallback) => callback({ search }));

      const result = await getGroupMembers(mockGroup.dn);

      expect(search).toHaveBeenLastCalledWith('DC=example,DC=com', expect.objectContaining({
        filter: `(memberOf=${mockGroup.dn})`,
        paged: { pageSize: 1000 },
      }));
      expect(result).toHaveLength(3);
      // A member that cannot be read is listed, not silently dropped.
      expect(result[2]).toMatchObject({ dn: foreignMember, type: 'unknown' });
      expect(result[0]).toEqual({
        dn: mockMemberUser.dn,
        cn: mockMemberUser.cn,
        samAccountName: 'user1',
        sAMAccountName: 'user1',
        displayName: 'User One',
        mail: 'user1@example.com',
        type: 'user',
      });
      expect(result[1]).toEqual({
        dn: mockMemberComputer.dn,
        cn: mockMemberComputer.cn,
        samAccountName: 'comp1$',
        sAMAccountName: 'comp1$',
        displayName: 'Computer One',
        mail: '',
        type: 'computer',
      });
    });
  });
});
