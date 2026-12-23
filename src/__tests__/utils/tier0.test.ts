import { describe, it, expect } from 'vitest';
import {
  isTierZeroGroup,
  isTierZeroUser,
  isTierZeroEntity,
} from '@/lib/utils/tier0';

describe('Tier-0 Security Classification Utilities', () => {
  describe('isTierZeroGroup', () => {
    it('identifies standard Tier-0 group names regardless of casing', () => {
      expect(isTierZeroGroup('Domain Admins')).toBe(true);
      expect(isTierZeroGroup('ENTERPRISE ADMINS')).toBe(true);
      expect(isTierZeroGroup('schema admins')).toBe(true);
      expect(isTierZeroGroup('Administrators')).toBe(true);
      expect(isTierZeroGroup('Account Operators')).toBe(true);
      expect(isTierZeroGroup('Backup Operators')).toBe(true);
    });

    it('identifies Tier-0 groups by distinguishedName', () => {
      expect(isTierZeroGroup('CN=Domain Admins,CN=Users,DC=corp,DC=local')).toBe(true);
      expect(isTierZeroGroup('cn=enterprise admins,cn=users,dc=domain,dc=com')).toBe(true);
      expect(isTierZeroGroup('CN=Schema Admins,CN=Users,DC=root,DC=forest')).toBe(true);
    });

    it('rejects standard non-privileged departmental groups', () => {
      expect(isTierZeroGroup('Marketing Team')).toBe(false);
      expect(isTierZeroGroup('HR Generalists')).toBe(false);
      expect(isTierZeroGroup('CN=All Staff,OU=Groups,DC=corp,DC=local')).toBe(false);
      expect(isTierZeroGroup('Domain Admins Backup')).toBe(false);
      expect(isTierZeroGroup(null)).toBe(false);
      expect(isTierZeroGroup(undefined)).toBe(false);
    });
  });

  describe('isTierZeroUser', () => {
    it('identifies built-in Tier-0 account usernames', () => {
      expect(isTierZeroUser('Administrator')).toBe(true);
      expect(isTierZeroUser('ADMINISTRATOR')).toBe(true);
      expect(isTierZeroUser('krbtgt')).toBe(true);
      expect(isTierZeroUser({ samAccountName: 'Administrator' })).toBe(true);
      expect(isTierZeroUser({ samAccountName: 'krbtgt' })).toBe(true);
    });

    it('identifies users belonging to Tier-0 administrative groups', () => {
      const adminUser = {
        samAccountName: 'jdoe_adm',
        memberOf: [
          'CN=Domain Admins,CN=Users,DC=corp,DC=local',
          'CN=IT Staff,OU=Groups,DC=corp,DC=local',
        ],
      };
      expect(isTierZeroUser(adminUser)).toBe(true);
    });

    it('rejects standard non-privileged users', () => {
      const standardUser = {
        samAccountName: 'jdoe',
        memberOf: [
          'CN=Marketing Team,OU=Groups,DC=corp,DC=local',
          'CN=VPN Users,OU=Groups,DC=corp,DC=local',
        ],
      };
      expect(isTierZeroUser(standardUser)).toBe(false);
      expect(isTierZeroUser('jdoe')).toBe(false);
      expect(isTierZeroUser(null)).toBe(false);
      expect(isTierZeroUser(undefined)).toBe(false);
    });
  });

  describe('isTierZeroEntity', () => {
    it('handles polymorphic entities (users and groups)', () => {
      expect(isTierZeroEntity({ name: 'Domain Admins' })).toBe(true);
      expect(isTierZeroEntity({ samAccountName: 'Administrator' })).toBe(true);
      expect(isTierZeroEntity({ cn: 'Enterprise Admins' })).toBe(true);
      expect(isTierZeroEntity({ name: 'Standard Staff' })).toBe(false);
    });
  });
});
