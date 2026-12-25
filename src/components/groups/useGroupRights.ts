'use client';

import { useMemo } from 'react';
import { usePermissions, type Permission } from '@/lib/hooks/use-permissions';
import type { GroupRow } from '@/lib/types/dto';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import { PRIMARY_NOT_DELETED } from './group-text';

export type GroupAction = 'add-members' | 'export-members' | 'delete';

const NEEDS: Record<GroupAction, Permission> = {
  'add-members': 'canManageSecurityGroups',
  'export-members': 'canExport',
  delete: 'canDeleteGroups',
};

/** The same rules as the server, so that nobody fills in a form that is refused at the end. */
export function useGroupRights() {
  const { can, isAdmin } = usePermissions();
  return useMemo(() => {
    const isProtected = (group: GroupRow) => !isAdmin && isTierZeroGroup(group.dn);
    return {
      can,
      /** Is this action there at all? Someone who edits groups sees "Add members", with the reason why it is off. */
      offers: (action: GroupAction) => can(NEEDS[action]) || (action === 'add-members' && can('canEditGroups')),
      /** Why the action is off for this group, or undefined. */
      reason: (action: GroupAction, group: GroupRow): string | undefined => {
        if (!can(NEEDS[action])) return 'Only administrators can change group membership';
        if (action === 'export-members' && group.memberCount === 0) return group.hasPrimaryMembers ? 'AD does not list members by primary group' : 'The group has no members';
        if (isProtected(group)) return 'Tier-0 groups need an administrator';
        return action === 'delete' && group.hasPrimaryMembers ? PRIMARY_NOT_DELETED : undefined;
      },
      canEdit: (group: GroupRow) => can('canEditGroups') && !isProtected(group),
      canChangeMembers: (group: GroupRow) => can('canEditGroups') && can('canManageSecurityGroups') && !isProtected(group),
    };
  }, [can, isAdmin]);
}

export type GroupRights = ReturnType<typeof useGroupRights>;
