import { describe, it, expect } from 'vitest';
import { hasPermission } from '@/lib/services/auth.service';
import { RolePermissions } from '@/lib/config/app.config';
import { Role, SessionUser } from '@/lib/types/api';

describe('auth.service - hasPermission', () => {
  const adminUser: SessionUser = {
    dn: 'CN=Admin,CN=Users,DC=example,DC=com',
    samAccountName: 'admin',
    displayName: 'Admin User',
    email: 'admin@example.com',
    role: Role.ADMIN,
    permissions: []
  };

  const operatorUser: SessionUser = {
    dn: 'CN=Operator,CN=Users,DC=example,DC=com',
    samAccountName: 'operator',
    displayName: 'Operator User',
    email: 'operator@example.com',
    role: Role.OPERATOR,
    permissions: []
  };

  const readOnlyUser: SessionUser = {
    dn: 'CN=ReadOnly,CN=Users,DC=example,DC=com',
    samAccountName: 'readonly',
    displayName: 'ReadOnly User',
    email: 'readonly@example.com',
    role: Role.READ_ONLY,
    permissions: []
  };

  describe('Admin Role', () => {
    it('should have all admin permissions', () => {
      const adminPermissions = Object.keys(RolePermissions.admin) as Array<keyof typeof RolePermissions.admin>;

      adminPermissions.forEach(permission => {
        expect(hasPermission(adminUser, permission)).toBe(true);
      });
    });
  });

  describe('Operator Role', () => {
    it('should have canCreateUsers permission', () => {
      expect(hasPermission(operatorUser, 'canCreateUsers')).toBe(true);
    });

    it('should NOT have canDeleteUsers permission', () => {
      expect(hasPermission(operatorUser, 'canDeleteUsers')).toBe(false);
    });

    it('should NOT have canManagePermissions permission', () => {
      expect(hasPermission(operatorUser, 'canManagePermissions')).toBe(false);
    });
  });

  describe('Read Only Role', () => {
    it('should NOT have canCreateUsers permission', () => {
      expect(hasPermission(readOnlyUser, 'canCreateUsers')).toBe(false);
    });

    it('should have canViewAuditLogs permission', () => {
      expect(hasPermission(readOnlyUser, 'canViewAuditLogs')).toBe(false);
    });

    it('should have canExport permission', () => {
      expect(hasPermission(readOnlyUser, 'canExport')).toBe(false);
    });
  });

  describe('Edge Cases', () => {
    it('should return false for invalid roles', () => {
        const invalidUser = { ...readOnlyUser, role: 'invalid' as Role };
        expect(hasPermission(invalidUser, 'canCreateUsers')).toBe(false);
    });
  });
});
