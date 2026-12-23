import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type LdapCallback = (client: any) => any;
import { resolveDNs } from '@/lib/services/search.service';

vi.mock('@/lib/ldap', () => ({
  withLdap: vi.fn(),
}));

describe('Search Service - resolveDNs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should return empty array if no DNs provided', async () => {
    const result = await resolveDNs([]);
    expect(result).toEqual([]);
  });

  it('should resolve a user DN correctly', async () => {
    const { withLdap } = await import('@/lib/ldap');

    const mockUserEntry = {
      dn: 'CN=John Doe,OU=Users,DC=example,DC=com',
      cn: 'John Doe',
      displayName: 'John Doe',
      sAMAccountName: 'johndoe',
      mail: 'johndoe@example.com',
      objectClass: ['top', 'person', 'organizationalPerson', 'user'],
    };

      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
      return callback({
        search: vi.fn().mockResolvedValue({
          searchEntries: [mockUserEntry],
        }),
      });
    });

    const result = await resolveDNs(['CN=John Doe,OU=Users,DC=example,DC=com']);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      dn: 'CN=John Doe,OU=Users,DC=example,DC=com',
      cn: 'John Doe',
      displayName: 'John Doe',
      sAMAccountName: 'johndoe',
      samAccountName: 'johndoe',
      mail: 'johndoe@example.com',
      objectClass: ['top', 'person', 'organizationalPerson', 'user'],
      type: 'user',
    });
  });

  it('should resolve a computer DN correctly with case-insensitive objectClass and samAccountName', async () => {
    const { withLdap } = await import('@/lib/ldap');

    // LDAP server returns samAccountName with lowercase key and computer objectClass mixed casing
    const mockComputerEntry = {
      dn: 'CN=COMP-01,OU=Computers,DC=example,DC=com',
      cn: 'COMP-01',
      displayName: 'COMP-01$',
      samAccountName: 'COMP-01$',
      mail: '',
      objectClass: ['top', 'person', 'organizationalPerson', 'user', 'Computer'],
    };

      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
      return callback({
        search: vi.fn().mockResolvedValue({
          searchEntries: [mockComputerEntry],
        }),
      });
    });

    const result = await resolveDNs(['CN=COMP-01,OU=Computers,DC=example,DC=com']);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      dn: 'CN=COMP-01,OU=Computers,DC=example,DC=com',
      cn: 'COMP-01',
      displayName: 'COMP-01$',
      samAccountName: 'COMP-01$',
      sAMAccountName: 'COMP-01$',
      mail: '',
      objectClass: ['top', 'person', 'organizationalPerson', 'user', 'Computer'],
      type: 'computer',
    });
  });

  it('should resolve a group DN correctly', async () => {
    const { withLdap } = await import('@/lib/ldap');

    const mockGroupEntry = {
      dn: 'CN=Sales Group,OU=Groups,DC=example,DC=com',
      cn: 'Sales Group',
      displayName: 'Sales Group',
      sAMAccountName: 'salesgroup',
      mail: 'sales@example.com',
      objectClass: ['top', 'group'],
    };

      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
      return callback({
        search: vi.fn().mockResolvedValue({
          searchEntries: [mockGroupEntry],
        }),
      });
    });

    const result = await resolveDNs(['CN=Sales Group,OU=Groups,DC=example,DC=com']);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      dn: 'CN=Sales Group,OU=Groups,DC=example,DC=com',
      cn: 'Sales Group',
      displayName: 'Sales Group',
      sAMAccountName: 'salesgroup',
      samAccountName: 'salesgroup',
      mail: 'sales@example.com',
      objectClass: ['top', 'group'],
      type: 'group',
    });
  });
});
