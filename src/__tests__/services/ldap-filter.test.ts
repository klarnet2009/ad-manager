import { describe, expect, it } from 'vitest';
import { buildLDAPFilter } from '@/lib/services/search.service';
import { buildUserSearchClause, buildGroupSearchClause, buildUserFilter } from '@/lib/ldap/queries';

describe('buildLDAPFilter', () => {
  it('escapes values and emits valid LDAP operators', () => {
    expect(buildLDAPFilter({
      conjunction: 'and',
      conditions: [
        { field: 'cn', operator: 'contains', value: 'a*)(objectClass=*' },
        { field: 'department', operator: 'ne', value: 'Sales' },
        { field: 'whenCreated', operator: 'gt', value: '20260101000000.0Z' },
      ],
    })).toBe(
      '(&(cn=*a\\2a\\29\\28objectClass=\\2a*)(!(department=Sales))(whenCreated>=20260101000000.0Z))',
    );
  });

  it('rejects an injected attribute name', () => {
    expect(() => buildLDAPFilter({
      conjunction: 'and',
      conditions: [{ field: 'cn)(objectClass', operator: 'eq', value: 'user' }],
    })).toThrow('Unsupported LDAP attribute name');
  });
});

describe('buildUserSearchClause & buildUserFilter', () => {
  it('generates multi-attribute search clause for a single token', () => {
    const clause = buildUserSearchClause('jordan');
    expect(clause).toContain('sAMAccountName=*jordan*');
    expect(clause).toContain('givenName=*jordan*');
    expect(clause).toContain('sn=*jordan*');
    expect(clause).toContain('displayName=*jordan*');
    expect(clause).toContain('mail=*jordan*');
    expect(clause).toContain('userPrincipalName=*jordan*');
  });

  it('generates AND conjunction and phrase fallback for multi-word queries', () => {
    const clause = buildUserSearchClause('Jordan Example');
    expect(clause).toContain('givenName=*Jordan*');
    expect(clause).toContain('sn=*Example*');
    expect(clause).toContain('displayName=*Jordan Example*');
  });

  it('correctly escapes special LDAP characters in search query', () => {
    const clause = buildUserSearchClause('admin* (IT)');
    expect(clause).toContain('admin\\2a');
    expect(clause).toContain('\\28IT\\29');
  });

  it('buildUserFilter wraps user search clause with objectClass filters', () => {
    const filter = buildUserFilter({ search: 'john' });
    expect(filter).toMatch(/^\(&\(objectClass=user\)\(!\(objectClass=computer\)\)\(/);
    expect(filter).toContain('givenName=*john*');
    expect(filter).toContain('sn=*john*');
  });

  it('buildGroupSearchClause generates multi-attribute search clause', () => {
    const clause = buildGroupSearchClause('Domain Admins');
    expect(clause).toContain('sAMAccountName=*Domain*');
    expect(clause).toContain('sAMAccountName=*Admins*');
    expect(clause).toContain('displayName=*Domain Admins*');
  });
});
