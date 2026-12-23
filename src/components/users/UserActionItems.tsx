'use client';

import { FolderInput, KeyRound, LockOpen, Trash2, UserCheck, UserPlus, UserX, UsersRound } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui';
import type { UserRow } from '@/lib/types/dto';
import type { UserAction, UserRights } from './useUserRights';

const LABELS: Record<UserAction, { label: string; icon: React.ReactNode }> = {
  'reset-password': { label: 'Reset password', icon: <KeyRound /> },
  unlock: { label: 'Unlock', icon: <LockOpen /> },
  enable: { label: 'Enable', icon: <UserCheck /> },
  disable: { label: 'Disable', icon: <UserX /> },
  'add-to-group': { label: 'Add to group', icon: <UserPlus /> },
  clone: { label: 'Clone groups', icon: <UsersRound /> },
  move: { label: 'Move to OU', icon: <FolderInput /> },
  delete: { label: 'Delete', icon: <Trash2 /> },
};

/** What can be done with one account, as menu items. `more` leaves out what the inspector has as buttons. */
export default function UserActionItems({
  user,
  rights,
  onAction,
  more = false,
}: {
  user: UserRow;
  rights: UserRights;
  onAction: (action: UserAction, user: UserRow) => void;
  more?: boolean;
}) {
  const first: UserAction[] = more
    ? []
    : [...(user.lockedAt ? (['unlock'] as const) : []), 'reset-password', user.enabled ? 'disable' : 'enable'];
  const second: UserAction[] = more ? ['clone', 'move'] : ['add-to-group', 'clone', 'move'];
  const groups = [first, second, ['delete'] as UserAction[]]
    .map((actions) => actions.filter(rights.offers))
    .filter((actions) => actions.length > 0);

  return groups.map((actions, index) => (
    <div key={actions[0]} role="presentation">
      {index > 0 && <DropdownMenuSeparator />}
      {actions.map((action) => (
        <DropdownMenuItem
          key={action}
          icon={LABELS[action].icon}
          variant={action === 'delete' ? 'danger' : undefined}
          disabledReason={rights.reason(action, user)}
          onSelect={() => onAction(action, user)}
        >
          {LABELS[action].label}
        </DropdownMenuItem>
      ))}
    </div>
  ));
}
