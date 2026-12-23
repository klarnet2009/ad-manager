'use client';

import { useMemo } from 'react';
import { usePermissions, type Permission } from '@/lib/hooks/use-permissions';
import type { ComputerRow } from '@/lib/types/dto';
import { isDomainController, isTierZeroComputer } from './computer-type';

export type ComputerAction = 'enable' | 'disable' | 'move' | 'delete';

const NEEDS: Record<ComputerAction, Permission> = {
  enable: 'canEnableDisableUsers',
  disable: 'canEnableDisableUsers',
  move: 'canManageComputers',
  delete: 'canDeleteUsers',
};

/** The same rules as the server, so that nobody starts something that is refused at the end. */
export function useComputerRights() {
  const { can, isAdmin } = usePermissions();
  return useMemo(() => {
    const isProtected = (computer: ComputerRow) => !isAdmin && isTierZeroComputer(computer);
    return {
      can,
      isAdmin,
      /** Is this action there at all? */
      offers: (action: ComputerAction) => can(NEEDS[action]),
      /** Why the action is off for this computer, or undefined. */
      reason: (action: ComputerAction, computer: ComputerRow): string | undefined => {
        if (isProtected(computer)) return 'Tier-0 computers need an administrator';
        if (action === 'delete' && isDomainController(computer)) return 'Demote a domain controller instead of deleting it';
        return undefined;
      },
      canEdit: (computer: ComputerRow) => can('canManageComputers') && !isProtected(computer),
      isProtected,
    };
  }, [can, isAdmin]);
}

export type ComputerRights = ReturnType<typeof useComputerRights>;
