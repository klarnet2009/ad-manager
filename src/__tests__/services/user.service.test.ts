/**
 * User Service Tests
 * Unit tests for user service functions
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AlreadyExistsError, ConstraintViolationError, InsufficientAccessError, NoSuchAttributeError, type Change } from 'ldapts';

type LdapCallback = (client: any) => any;
import {
  listUsers,
  getUser,
  createUser,
  updateUser,
  resetUserPassword,
  deleteUser,
  enableUser,
  disableUser,
  addUserToGroup,
  removeUserFromGroup,
} from '@/lib/services/user.service';
import { DirectoryError, WRITE_RESULT_UNKNOWN } from '@/lib/ldap/errors';

vi.mock('@/lib/ldap', () => ({
  withLdap: vi.fn(),
  fetchProgressive: vi.fn().mockRejectedValue(new Error('progressive search disabled in unit tests')),
  getCachedList: vi.fn((_key: string, loader: () => Promise<unknown>) => loader()),
  countEntries: vi.fn(),
}));

vi.mock('@/lib/db/sqlite', () => ({
  getLocalUser: vi.fn((username: string) => (username === 'breakglass' ? { username } : undefined)),
  getAppSetting: vi.fn((_key: string, preset: string) => preset),
}));


const mockUser = {
  dn: 'CN=John Smith,OU=Users,DC=example,DC=com',
  cn: 'John Smith',
  samAccountName: 'jsmith',
  userPrincipalName: 'jsmith@example.com',
  displayName: 'John Smith',
  givenName: 'John',
  sn: 'Smith',
  mail: 'jsmith@example.com',
  department: 'IT',
  title: 'Developer',
  company: 'Example Inc',
  manager: 'CN=Jane Manager,OU=Users,DC=example,DC=com',
  telephoneNumber: '555-1234',
  mobile: '555-5678',
  streetAddress: '123 Main St',
  l: 'Seattle',
  st: 'WA',
  postalCode: '98101',
  co: 'United States',
  memberOf: ['CN=Domain Users,CN=Users,DC=example,DC=com'],
  userAccountControl: 512,
  enabled: true,
  passwordNeverExpires: false,
  mustChangePassword: false,
  lastLogon: '2024-01-15T10:30:00Z',
  whenCreated: '2024-01-01T09:00:00Z',
};

/** The list asks separately for accounts without a display name, and this one has one. */
const findMockUser = vi.fn(async (_base: string, { filter }: { filter: string }) => ({
  searchEntries: filter.includes('(!(displayName=*))') ? [] : [mockUser],
}));

/** An LDAP client stand-in that holds one user entry and records every write. */
async function useDirectory(entry: Record<string, unknown> = {}) {
  const { withLdap } = await import('@/lib/ldap');
  const writes: unknown[] = [];
  const values = (change: Change) =>
    change.modification.values.map((value) => (Buffer.isBuffer(value) ? value.toString('utf16le') : value));
  const client = {
    add: vi.fn(async (dn: string, attributes: Record<string, unknown>) => {
      writes.push(['add', dn, attributes]);
      entry = { ...entry, ...attributes };
    }),
    modify: vi.fn(async (dn: string, changes: Change[]) => {
      writes.push(['modify', dn, changes.map((c) => [c.operation, c.modification.type, ...values(c)])]);
    }),
    del: vi.fn(async (dn: string) => {
      writes.push(['del', dn]);
    }),
    // Nobody is a member of a group here.
    search: vi.fn(async (dn: string, options?: { filter?: string }): Promise<{ searchEntries: Record<string, unknown>[] }> => ({
      searchEntries: options?.filter?.startsWith('(member=') ? [] : [{ dn, ...entry }],
    })),
  };
  (withLdap as any).mockImplementation((callback: LdapCallback) => callback(client));
  return { client, writes };
}

const newUser = {
  samAccountName: 'newuser',
  userPrincipalName: 'newuser@example.com',
  givenName: 'New',
  sn: 'User',
  displayName: 'New User',
  mail: '',
  password: 'Password123!',
};
const newUserDn = 'CN=New User,CN=Users,DC=example,DC=com';

describe('User Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('listUsers', () => {
    it('should return paginated users', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: findMockUser,
        });
      });

      const result = await listUsers({ page: 1, pageSize: 10 });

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
          search: findMockUser,
        });
      });

      const result = await listUsers({ search: 'John' });

      expect(result.items).toHaveLength(1);
      expect(withLdap).toHaveBeenCalled();
    });

    it('should filter by enabled status', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: findMockUser,
        });
      });

      await listUsers({ enabled: true });

      expect(withLdap).toHaveBeenCalled();
    });

    it('should filter by department', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: findMockUser,
        });
      });

      await listUsers({ department: 'IT' });

      expect(withLdap).toHaveBeenCalled();
    });

    it('should sort users by specified field', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: findMockUser,
        });
      });

      await listUsers({ sortBy: 'displayName', sortOrder: 'asc' });

      expect(withLdap).toHaveBeenCalled();
    });



    it('should handle LDAP errors gracefully', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockRejectedValue(new Error('LDAP connection failed'));

      await expect(listUsers()).rejects.toThrow('A directory error occurred');
    });
  });

  describe('getUser', () => {
    it('should return user by DN', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [{
              dn: mockUser.dn,
              cn: [mockUser.cn],
              sAMAccountName: [mockUser.samAccountName],
              userPrincipalName: [mockUser.userPrincipalName],
              displayName: [mockUser.displayName],
              givenName: [mockUser.givenName],
              sn: [mockUser.sn],
              mail: [mockUser.mail],
              department: [mockUser.department],
              title: [mockUser.title],
              company: [mockUser.company],
              manager: [mockUser.manager],
              telephoneNumber: [mockUser.telephoneNumber],
              mobile: [mockUser.mobile],
              streetAddress: [mockUser.streetAddress],
              l: [mockUser.l],
              st: [mockUser.st],
              postalCode: [mockUser.postalCode],
              co: [mockUser.co],
              memberOf: mockUser.memberOf,
              userAccountControl: [mockUser.userAccountControl],
              lastLogon: [mockUser.lastLogon],
              whenCreated: [mockUser.whenCreated],
            }],
          }),
        });
      });

      const result = await getUser(mockUser.dn);

      expect(result.dn).toBe(mockUser.dn);
      expect(result.samAccountName).toBe(mockUser.samAccountName);
    });

    it('should throw error if user not found', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [],
          }),
        });
      });

      await expect(getUser('CN=Nonexistent,OU=Users,DC=example,DC=com'))
        .rejects.toThrow('User not found');
    });
  });

  describe('createUser', () => {
    it('refuses the name of the local administrator', async () => {
      const { client } = await useDirectory();
      await expect(createUser({ ...newUser, samAccountName: 'BreakGlass' })).rejects.toThrow('local administrator');
      expect(client.add).not.toHaveBeenCalled();
    });

    it('adds the account disabled, sets the password, then enables it without "password not required"', async () => {
      const { writes } = await useDirectory();

      const created = await createUser(newUser);

      expect(created.dn).toBe(newUserDn);
      expect(created.warnings).toBeUndefined();
      expect(writes).toEqual([
        ['add', newUserDn, {
          objectClass: ['top', 'person', 'organizationalPerson', 'user'],
          sAMAccountName: 'newuser',
          userAccountControl: '514',
          userPrincipalName: 'newuser@example.com',
          givenName: 'New',
          sn: 'User',
          displayName: 'New User',
        }],
        ['modify', newUserDn, [['replace', 'unicodePwd', '"Password123!"'], ['replace', 'pwdLastSet', '0']]],
        ['modify', newUserDn, [['delete', 'userAccountControl', '514'], ['add', 'userAccountControl', '512']]],
      ]);
    });

    it('applies the account options of the form', async () => {
      const { writes } = await useDirectory();

      await createUser({ ...newUser, enabled: false, passwordNeverExpires: true, mustChangePassword: false });

      expect(writes.slice(1)).toEqual([
        ['modify', newUserDn, [['replace', 'unicodePwd', '"Password123!"']]],
        ['modify', newUserDn, [['delete', 'userAccountControl', '514'], ['add', 'userAccountControl', String(514 | 0x10000)]]],
      ]);
    });

    it('needs a password unless the account stays disabled', async () => {
      const { client, writes } = await useDirectory();
      const withoutPassword = { ...newUser, password: undefined };

      await expect(createUser(withoutPassword)).rejects.toThrow('Set a password');
      expect(client.add).not.toHaveBeenCalled();

      await createUser({ ...withoutPassword, enabled: false });
      expect(writes.map((write) => (write as string[])[0])).toEqual(['add']);
    });

    it('removes the new account when the directory rejects the password', async () => {
      const { client, writes } = await useDirectory();
      client.modify.mockRejectedValueOnce(new ConstraintViolationError('0000052D: Constraint violation'));

      await expect(createUser(newUser)).rejects.toThrow(/rejected the password.*The user was not created/);
      expect(writes.at(-1)).toEqual(['del', newUserDn]);
    });

    it('does not ask to check an account that was removed after a timeout', async () => {
      const { client } = await useDirectory();
      client.modify.mockRejectedValueOnce(new DirectoryError(WRITE_RESULT_UNKNOWN));

      await expect(createUser(newUser)).rejects.toThrow('The directory did not answer in time. The user was not created.');
      expect(client.del).toHaveBeenCalledWith(newUserDn);
    });

    it('says that the account remains when it cannot be removed again', async () => {
      const { client } = await useDirectory();
      client.modify.mockRejectedValueOnce(new ConstraintViolationError('0000052D: Constraint violation'));
      client.del.mockRejectedValueOnce(new InsufficientAccessError());

      await expect(createUser(newUser)).rejects.toThrow('The unfinished account newuser could not be removed');
    });

    it('never deletes an account that existed before', async () => {
      const { client } = await useDirectory();
      client.add.mockRejectedValueOnce(new AlreadyExistsError());

      await expect(createUser(newUser)).rejects.toThrow('The logon name newuser is already in use');
      expect(client.del).not.toHaveBeenCalled();
    });

    it.each([
      ['a server that names only a constraint', new ConstraintViolationError('constraint')],
      ['AD, which has a code for it', new ConstraintViolationError('000021C8: AtrErr: DSID-03200BBA, #1')],
    ])('names a user principal name that is in use, on %s', async (_server, refusal) => {
      const { client } = await useDirectory();
      client.add.mockRejectedValueOnce(refusal);
      await expect(createUser(newUser)).rejects.toMatchObject({
        code: 'name_taken', field: 'userPrincipalName', message: 'This user principal name is already in use. Choose another one',
      });
      expect(client.del).not.toHaveBeenCalled();
    });

    it('does not blame the user principal name for another constraint', async () => {
      const { client } = await useDirectory();
      client.add.mockRejectedValueOnce(new ConstraintViolationError('constraint'));
      client.search.mockResolvedValueOnce({ searchEntries: [] });
      await expect(createUser(newUser)).rejects.toThrow('The operation violates a constraint');
    });

    it('tells a taken object name from a taken logon name', async () => {
      const { client } = await useDirectory();
      client.add.mockRejectedValueOnce(new AlreadyExistsError());
      client.search.mockResolvedValueOnce({ searchEntries: [] });

      await expect(createUser({ ...newUser, ou: 'OU=Sales,DC=example,DC=com' })).rejects.toMatchObject({
        code: 'name_taken',
        message: 'Sales already contains an object called "New User". Change the display name or choose another place',
      });
    });

    it('creates the account in the chosen OU, named and escaped like in ADUC', async () => {
      const { writes } = await useDirectory();
      await createUser({ ...newUser, displayName: 'Smith, #1 "Jo"', ou: 'OU=Sales,DC=example,DC=com' });
      expect((writes[0] as unknown[])[1]).toBe('CN=Smith\\, #1 \\"Jo\\",OU=Sales,DC=example,DC=com');
    });

    it('reports the groups that could not be assigned', async () => {
      const { client } = await useDirectory();
      const modify = client.modify.getMockImplementation()!;
      client.modify.mockImplementation(async (dn, changes) => {
        if (dn.startsWith('CN=Protected')) throw new InsufficientAccessError();
        return modify(dn, changes);
      });

      const created = await createUser({
        ...newUser,
        memberOf: ['CN=Staff,OU=Groups,DC=example,DC=com', 'CN=Protected,OU=Groups,DC=example,DC=com'],
      });

      expect(created.warnings).toEqual([
        'Add to group Protected: Insufficient access rights to perform this operation',
      ]);
    });

    it('reports a created account as created when it cannot be read back', async () => {
      const { client, writes } = await useDirectory();
      const search = client.search.getMockImplementation()!;
      const group = 'CN=Staff,OU=Groups,DC=example,DC=com';
      // The first search belongs to the change of userAccountControl.
      client.search.mockImplementationOnce(search).mockRejectedValue(new Error('socket hang up'));

      const created = await createUser({ ...newUser, memberOf: [group] });

      expect(created).toMatchObject({
        dn: newUserDn,
        samAccountName: 'newuser',
        displayName: 'New User',
        userAccountControl: 512,
        mustChangePassword: true,
        memberOf: [group],
        warnings: [expect.stringContaining('could not be read back')],
      });
      expect(writes.map((write) => (write as string[])[0])).not.toContain('del');
    });

    it('should reject invalid samAccountName', async () => {
      await expect(createUser({
        samAccountName: 'invalid name!',
        userPrincipalName: 'test@example.com',
        givenName: 'Test',
        sn: 'User',
        displayName: 'Test User',
        password: 'Password123!',
      })).rejects.toThrow('Invalid samAccountName format');
    });

    it('should reject invalid email', async () => {
      await expect(createUser({
        samAccountName: 'validname',
        userPrincipalName: 'invalid-email',
        givenName: 'Test',
        sn: 'User',
        displayName: 'Test User',
        mail: 'invalid-email',
        password: 'Password123!',
      })).rejects.toThrow('Invalid email format');
    });
  });

  describe('updateUser', () => {
    it('clears an attribute for an empty string and leaves absent fields alone', async () => {
      const { writes } = await useDirectory();

      await updateUser(mockUser.dn, { mobile: '', manager: '', description: '', title: 'Lead' });

      expect(writes).toHaveLength(1);
      const changes = (writes[0] as [string, string, unknown[]])[2];
      expect(changes).toHaveLength(4);
      expect(changes).toEqual(expect.arrayContaining([
        ['replace', 'mobile'],
        ['replace', 'manager'],
        ['replace', 'description'],
        ['replace', 'title', 'Lead'],
      ]));
    });

    it('names a user principal name that another account has, but not the own one', async () => {
      const { client } = await useDirectory();
      client.modify.mockRejectedValue(new ConstraintViolationError('constraint'));
      client.search.mockResolvedValueOnce({ searchEntries: [{ dn: 'CN=Other,OU=Users,DC=example,DC=com' }] });
      await expect(updateUser(mockUser.dn, { userPrincipalName: 'other@example.com' })).rejects.toMatchObject({ code: 'name_taken', field: 'userPrincipalName' });
      client.search.mockResolvedValueOnce({ searchEntries: [{ dn: mockUser.dn.toLowerCase() }] });
      await expect(updateUser(mockUser.dn, { userPrincipalName: 'jsmith@example.com', title: 'x' })).rejects.toThrow('The operation violates a constraint');
    });

    it('does not write pwdLastSet when the flag is absent or unchanged', async () => {
      const { writes } = await useDirectory({ userAccountControl: '512', pwdLastSet: '133500000000000000' });

      await updateUser(mockUser.dn, { title: 'Lead' });
      await updateUser(mockUser.dn, { mustChangePassword: false, passwordNeverExpires: false });

      expect(JSON.stringify(writes)).not.toContain('pwdLastSet');
      expect(writes).toHaveLength(1);
    });

    it('writes pwdLastSet when the flag changes', async () => {
      const { writes } = await useDirectory({ pwdLastSet: '133500000000000000' });

      await updateUser(mockUser.dn, { mustChangePassword: true });

      expect(writes).toEqual([['modify', mockUser.dn, [['replace', 'pwdLastSet', '0']]]]);
    });

    it('refuses an object outside the user scope', async () => {
      const { client } = await useDirectory();

      await expect(updateUser('CN=x,CN=Configuration,DC=example,DC=com', { title: 'x' })).rejects.toThrow('not in scope');
      expect(client.modify).not.toHaveBeenCalled();
    });
  });

  describe('enableUser and disableUser', () => {
    it('change only the disabled bit', async () => {
      const smartcardRequired = 0x40000;
      const { writes } = await useDirectory({ userAccountControl: String(514 | smartcardRequired) });

      await enableUser(mockUser.dn);
      await disableUser(mockUser.dn);

      // The second call finds the account disabled already, so it writes nothing.
      expect(writes).toEqual([['modify', mockUser.dn, [
        ['delete', 'userAccountControl', String(514 | smartcardRequired)],
        ['add', 'userAccountControl', String(512 | smartcardRequired)],
      ]]]);
    });

    it('repeat the change on fresh data when someone else was faster', async () => {
      const { client, writes } = await useDirectory();
      client.search
        .mockResolvedValueOnce({ searchEntries: [{ dn: mockUser.dn, userAccountControl: '512' }] })
        .mockResolvedValueOnce({ searchEntries: [{ dn: mockUser.dn, userAccountControl: '66048' }] });
      client.modify.mockRejectedValueOnce(new NoSuchAttributeError());

      await disableUser(mockUser.dn);

      expect(writes).toEqual([['modify', mockUser.dn, [
        ['delete', 'userAccountControl', '66048'],
        ['add', 'userAccountControl', '66050'],
      ]]]);
    });

    it('write nothing when the current state cannot be read', async () => {
      const { client } = await useDirectory({ userAccountControl: [] });

      await expect(enableUser(mockUser.dn)).rejects.toThrow('could not be read');
      expect(client.modify).not.toHaveBeenCalled();
    });
  });

  describe('resetUserPassword', () => {
    it('sets the password and the forced change in one request', async () => {
      const { writes } = await useDirectory();

      const password = await resetUserPassword(mockUser.dn);

      expect(writes).toEqual([['modify', mockUser.dn, [
        ['replace', 'unicodePwd', `"${password}"`],
        ['replace', 'pwdLastSet', '0'],
      ]]]);
      expect(password).toHaveLength(16);
    });

    it.each([
      ['20', '256', 20],
      ['100', '256', 100],
      ['8', '12', 12],
    ])('generates a password that meets the rules %s to %s', async (min, max, length) => {
      await useDirectory();
      vi.stubEnv('PASSWORD_MIN_LENGTH', min);
      vi.stubEnv('PASSWORD_MAX_LENGTH', max);
      expect(await resetUserPassword(mockUser.dn)).toHaveLength(length);
      vi.unstubAllEnvs();
    });
  });

  describe('deleteUser', () => {
    it('should delete user', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          del: vi.fn().mockResolvedValue(undefined),
        });
      });

      await deleteUser(mockUser.dn);

      expect(withLdap).toHaveBeenCalled();
    });
  });

  describe('addUserToGroup', () => {
    it('should add user to group', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          modify: vi.fn().mockResolvedValue(undefined),
        });
      });

      await addUserToGroup(mockUser.dn, 'CN=TestGroup,OU=Groups,DC=example,DC=com');

      expect(withLdap).toHaveBeenCalled();
    });
  });

  describe('removeUserFromGroup', () => {
    it('should remove user from group', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          modify: vi.fn().mockResolvedValue(undefined),
        });
      });

      await removeUserFromGroup(mockUser.dn, 'CN=TestGroup,OU=Groups,DC=example,DC=com');

      expect(withLdap).toHaveBeenCalled();
    });
  });
});
