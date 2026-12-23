'use client';

import { useCallback } from 'react';
import { RolePermissions } from '@/lib/config/app.config';
import { useSession } from './use-session';

export type Permission = keyof typeof RolePermissions.admin;

/** UI gating only, the API enforces the same table. Nothing is allowed until the session has loaded. */
export function usePermissions() {
  const { user } = useSession();
  const role = user?.role as keyof typeof RolePermissions | undefined;
  const can = useCallback(
    (permission: Permission) => (role ? RolePermissions[role]?.[permission] ?? false : false),
    [role]
  );
  return { can, isAdmin: role === 'admin' };
}
