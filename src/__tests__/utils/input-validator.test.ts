import { describe, it, expect } from 'vitest';
import {
  dnSchema,
  resolveDnsBodySchema,
  objectIdSchema,
  scopedDnSchema,
  searchParamsSchema,
  updateUserBodySchema,
  createUserBodySchema,
  bulkUsersBodySchema,
  userFormSchema,
  groupFormSchema,
  resetPasswordSchema,
  setupFormSchema,
} from '@/lib/utils/input-validator';


describe('Input Validator Schemas', () => {
  describe('dnSchema', () => {
    it('should validate typical DNs', () => {
      const validDn = 'CN=John Doe,OU=Users,DC=domain,DC=local';
      expect(dnSchema.safeParse(validDn).success).toBe(true);
    });

    it('should validate DNs with accented/Unicode characters', () => {
      const accentedDn = 'CN=Jānis Bērziņš,OU=Users,DC=domain,DC=local';
      expect(dnSchema.safeParse(accentedDn).success).toBe(true);
    });

    it('should validate DNs with parentheses', () => {
      const parenDn = 'CN=Users (Standard),DC=domain,DC=local';
      expect(dnSchema.safeParse(parenDn).success).toBe(true);
    });

    it('should reject DNs with invalid characters', () => {
      const invalidDn = 'CN=John<Doe>,OU=Users;DC=domain,DC=local';
      expect(dnSchema.safeParse(invalidDn).success).toBe(false);
    });
  });

  it('refuses a very long DN in a list quickly', () => {
    const body = { dns: ['CN=a,'.repeat(200_000) + 'DC=domain,DC=local'] };
    const start = performance.now();
    const result = resolveDnsBodySchema.safeParse(body);
    expect(performance.now() - start).toBeLessThan(50);
    expect(result.error?.issues[0].message).toBe('DN too long');
  });

  describe('objectIdSchema', () => {
    it('should validate typical IDs', () => {
      const validId = 'CN=Admin Group,OU=Groups,DC=domain,DC=local';
      expect(objectIdSchema.safeParse(validId).success).toBe(true);
    });

    it('should validate IDs with accented/Unicode characters', () => {
      const accentedId = 'CN=Līga Ozoliņa-Example,OU=Users,DC=domain,DC=local';
      expect(objectIdSchema.safeParse(accentedId).success).toBe(true);
    });

    it('should reject IDs with invalid characters', () => {
      const invalidId = 'CN=Admin;Group';
      expect(objectIdSchema.safeParse(invalidId).success).toBe(false);
    });
  });

  it('keeps the `ou` list filter inside the directory scope', () => {
    const accepts = (ou: string) => searchParamsSchema.safeParse({ ou }).success;
    const base = process.env.LDAP_BASE_DN;
    expect(accepts(`OU=Staff,${base}`)).toBe(true);
    expect(accepts(`CN=Sites,CN=Configuration,${base}`)).toBe(false);
    expect(accepts('OU=Staff,DC=other,DC=test')).toBe(false);
  });

  describe('scopedDnSchema', () => {
    // Note: scopedDnSchema has a refine step (isDnUnderBaseRefine) which checks if DN is under LDAP_BASE_DN.
    // In unit test environment, LDAP_BASE_DN might not be defined or could be something else.
    // However, we can test the regex/validation part before the refine, or configure process.env.LDAP_BASE_DN.
    // Let's configure process.env.LDAP_BASE_DN to 'DC=domain,DC=local' for the tests.
    
    it('should validate typical scoped DNs under base DN', () => {
      process.env.LDAP_BASE_DN = 'DC=domain,DC=local';
      const validDn = 'CN=John Doe,OU=Users,DC=domain,DC=local';
      expect(scopedDnSchema.safeParse(validDn).success).toBe(true);
    });

    it('should validate scoped DNs with accented/Unicode characters', () => {
      process.env.LDAP_BASE_DN = 'DC=domain,DC=local';
      const accentedDn = 'CN=Jānis Bērziņš,OU=Users,DC=domain,DC=local';
      expect(scopedDnSchema.safeParse(accentedDn).success).toBe(true);
    });

    it('should validate scoped DNs with parentheses', () => {
      process.env.LDAP_BASE_DN = 'DC=domain,DC=local';
      const parenDn = 'CN=My Group (Special),OU=Users,DC=domain,DC=local';
      expect(scopedDnSchema.safeParse(parenDn).success).toBe(true);
    });

    it('should reject scoped DNs with invalid characters', () => {
      process.env.LDAP_BASE_DN = 'DC=domain,DC=local';
      const invalidDn = 'CN=John<Doe>,OU=Users;DC=domain,DC=local';
      expect(scopedDnSchema.safeParse(invalidDn).success).toBe(false);
    });
  });

  describe('user body schemas', () => {
    const base = 'DC=domain,DC=local';

    it('does not turn an absent or null manager into "clear the manager"', () => {
      expect(updateUserBodySchema.parse({ title: 'x' }).manager).toBeUndefined();
      expect(updateUserBodySchema.parse({ manager: null }).manager).toBeUndefined();
      expect(updateUserBodySchema.parse({ manager: '' }).manager).toBe('');
    });

    it('accepts group deltas with any legal character and refuses unknown keys', () => {
      process.env.LDAP_BASE_DN = base;
      expect(updateUserBodySchema.safeParse({ addGroups: [`CN=R&D,OU=IT,${base}`] }).success).toBe(true);
      expect(updateUserBodySchema.safeParse({ addGroups: [`CN=x,CN=System,${base}`] }).success).toBe(false);
      expect(updateUserBodySchema.safeParse({ userAccountControl: 512, unicodePwd: 'x' }).success).toBe(false);
      expect(createUserBodySchema.safeParse({ samAccountName: 'a', displayName: 'A', password: 'x', spn: 'y' }).success).toBe(false);
    });

    it('keeps confirmation and reason of a bulk request', () => {
      process.env.LDAP_BASE_DN = base;
      const ids = [`CN=a,${base}`];
      expect(bulkUsersBodySchema.parse({ action: 'delete', ids, confirm: true, reason: 'Left' })).toMatchObject({
        operation: 'delete',
        users: ids,
        confirm: true,
        reason: 'Left',
      });
    });
  });

  describe('Form Validation Schemas', () => {
    describe('userFormSchema', () => {
      it('should validate valid user form input', () => {
        const validUser = {
          samAccountName: 'jdoe',
          displayName: 'John Doe',
          givenName: 'John',
          sn: 'Doe',
          mail: 'jdoe@example.com',
          enabled: true,
        };
        expect(userFormSchema.safeParse(validUser).success).toBe(true);
      });

      it('should reject missing samAccountName or displayName', () => {
        expect(userFormSchema.safeParse({ samAccountName: '', displayName: 'Test' }).success).toBe(false);
        expect(userFormSchema.safeParse({ samAccountName: 'test', displayName: '' }).success).toBe(false);
      });

      it('should reject mismatched passwords when password is provided', () => {
        const invalidPasswords = {
          samAccountName: 'jdoe',
          displayName: 'John Doe',
          password: 'Password123!',
          confirmPassword: 'DifferentPassword123!',
        };
        expect(userFormSchema.safeParse(invalidPasswords).success).toBe(false);
      });
    });

    describe('groupFormSchema', () => {
      it('should validate valid group form input', () => {
        const validGroup = {
          name: 'IT Admins',
          description: 'IT Administrators group',
          groupType: 'Security',
          groupScope: 'Global',
        };
        expect(groupFormSchema.safeParse(validGroup).success).toBe(true);
      });

      it('should reject empty group name', () => {
        expect(groupFormSchema.safeParse({ name: '' }).success).toBe(false);
      });
    });

    describe('resetPasswordSchema', () => {
      it('should validate strong matching passwords', () => {
        const validReset = {
          newPassword: 'Str0ng!Password',
          confirmPassword: 'Str0ng!Password',
          forceChangeOnNextLogin: true,
        };
        expect(resetPasswordSchema.safeParse(validReset).success).toBe(true);
      });

      it('should reject weak password or mismatch', () => {
        expect(resetPasswordSchema.safeParse({
          newPassword: 'short',
          confirmPassword: 'short',
        }).success).toBe(false);

        expect(resetPasswordSchema.safeParse({
          newPassword: 'Str0ng!Password1',
          confirmPassword: 'Str0ng!Password2',
        }).success).toBe(false);
      });
    });

    describe('setupFormSchema', () => {
      const baseSetup = {
        domain: 'corp.local',
        server: 'dc1.corp.local',
        username: 'administrator',
        password: 'SecretPassword123',
        useSSL: true,
        localAdminUsername: 'admin',
        localAdminPassword: 'Str0ng!Break1',
        localAdminConfirm: 'Str0ng!Break1',
      };

      it('should validate complete setup input', () => {
        expect(setupFormSchema.safeParse(baseSetup).success).toBe(true);
      });

      it('should reject a weak local admin password', () => {
        expect(
          setupFormSchema.safeParse({ ...baseSetup, localAdminPassword: 'weak', localAdminConfirm: 'weak' }).success
        ).toBe(false);
      });

      it('should reject a mismatched local admin confirmation', () => {
        expect(
          setupFormSchema.safeParse({ ...baseSetup, localAdminConfirm: 'Str0ng!Break2' }).success
        ).toBe(false);
      });

      it('should reject a local admin password containing newlines', () => {
        const bad = 'Str0ng!Break1\nLDAP_URL=evil';
        expect(
          setupFormSchema.safeParse({ ...baseSetup, localAdminPassword: bad, localAdminConfirm: bad }).success
        ).toBe(false);
      });

      it('should reject an invalid local admin username', () => {
        expect(
          setupFormSchema.safeParse({ ...baseSetup, localAdminUsername: 'ad min!' }).success
        ).toBe(false);
      });
    });
  });
});

