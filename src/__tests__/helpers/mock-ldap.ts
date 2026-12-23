/**
 * Mock LDAP Client for Testing
 */

export interface MockLDAPEntry {
  dn: string;
  cn: string;
  sAMAccountName: string;
  displayName?: string;
  mail?: string;
  memberOf?: string[];
  objectClass: string[];
}

export interface MockSearchOptions {
  filter?: string;
  scope?: string;
  attributes?: string[];
}

export class MockLDAPClient {
  private entries: MockLDAPEntry[] = [];

  constructor(initialEntries: MockLDAPEntry[] = []) {
    this.entries = initialEntries;
  }

  async search(base: string, options: MockSearchOptions) {
    let results = [...this.entries];

    if (options.filter) {
      const filterStr = options.filter.toLowerCase();
      results = results.filter(entry => {
        const dnMatch = entry.dn.toLowerCase().includes(filterStr);
        const samMatch = entry.sAMAccountName.toLowerCase().includes(filterStr);
        const cnMatch = entry.cn.toLowerCase().includes(filterStr);
        return dnMatch || samMatch || cnMatch;
      });
    }

    return {
      searchEntries: results,
    };
  }

  async bind(dn: string, password: string): Promise<boolean> {
    // Mock successful bind for test credentials
    return dn.includes('test') && password === 'test-password';
  }

  async unbind(): Promise<void> {
    // Mock unbind
  }

  addEntry(entry: MockLDAPEntry): void {
    this.entries.push(entry);
  }

  clearEntries(): void {
    this.entries = [];
  }
}

export function createMockLDAPClient(entries: MockLDAPEntry[] = []): MockLDAPClient {
  return new MockLDAPClient(entries);
}

export const sampleUsers: MockLDAPEntry[] = [
  {
    dn: 'CN=Test User,CN=Users,DC=test,DC=local',
    cn: 'Test User',
    sAMAccountName: 'testuser',
    displayName: 'Test User',
    mail: 'testuser@test.local',
    memberOf: ['CN=Domain Admins,CN=Users,DC=test,DC=local'],
    objectClass: ['user', 'person'],
  },
  {
    dn: 'CN=Another User,CN=Users,DC=test,DC=local',
    cn: 'Another User',
    sAMAccountName: 'anotheruser',
    displayName: 'Another User',
    mail: 'anotheruser@test.local',
    memberOf: ['CN=Users,CN=Users,DC=test,DC=local'],
    objectClass: ['user', 'person'],
  },
];

export const sampleGroups: MockLDAPEntry[] = [
  {
    dn: 'CN=Domain Admins,CN=Users,DC=test,DC=local',
    cn: 'Domain Admins',
    sAMAccountName: 'Domain Admins',
    objectClass: ['group'],
  },
  {
    dn: 'CN=Enterprise Admins,CN=Users,DC=test,DC=local',
    cn: 'Enterprise Admins',
    sAMAccountName: 'Enterprise Admins',
    objectClass: ['group'],
  },
];
