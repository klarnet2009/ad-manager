'use client';

import { useMemo } from 'react';
import { usePermissions, type Permission } from '@/lib/hooks/use-permissions';
import { useSession } from '@/lib/hooks/use-session';
import type { UserRow } from '@/lib/types/dto';
import { isTierZeroUser } from '@/lib/utils/tier0';

export type UserAction = 'reset-password' | 'unlock' | 'enable' | 'disable' | 'add-to-group' | 'clone' | 'move' | 'delete';

const NEEDS: Record<UserAction, Permission> = {
  'reset-password': 'canResetPasswords',
  unlock: 'canResetPasswords',
  enable: 'canEnableDisableUsers',
  disable: 'canEnableDisableUsers',
  'add-to-group': 'canManageSecurityGroups',
  clone: 'canManageSecurityGroups',
  move: 'canEditUsers',
  delete: 'canDeleteUsers',
};

/** The same rules as the server, so that nobody fills in a form that is refused at the end. */
export function useUserRights() {
  const { can, isAdmin } = usePermissions();
  const { user: me } = useSession();
  const myName = me?.samAccountName?.toLowerCase();
  return useMemo(() => {
    const isProtected = (user: UserRow) => !isAdmin && isTierZeroUser(user);
    return {
      can,
      isAdmin,
      /** Is this action there at all? Someone who edits accounts sees the group actions, with the reason why they are off. */
      offers: (action: UserAction) =>
        can(NEEDS[action]) || ((action === 'add-to-group' || action === 'clone') && can('canEditUsers')),
      /** Why the action is off for this account, or undefined. */
      reason: (action: UserAction, user: UserRow): string | undefined => {
        if (!can(NEEDS[action])) return 'Only administrators can change group membership';
        if (isProtected(user)) return 'Tier-0 accounts need an administrator';
        if (action === 'reset-password' && myName === user.samAccountName.toLowerCase()) return 'You cannot reset your own password here';
        return undefined;
      },
      canEdit: (user: UserRow) => can('canEditUsers') && !isProtected(user),
      isProtected,
    };
  }, [can, isAdmin, myName]);
}

export type UserRights = ReturnType<typeof useUserRights>;
