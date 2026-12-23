'use client';

import { useState } from 'react';
import DirectoryPicker, { type DirectoryEntry } from '@/components/directory/DirectoryPicker';
import { FormDialog } from '@/components/ui';
import { containerPath, type BulkResult } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { parentDn, rdnOf } from '@/lib/utils/dn-helpers';
import { isSameDn } from '@/lib/utils/dn-scope';
import { nameUsers, useUserBulk } from './useUserBulk';

export interface UsersDialogProps {
  isOpen: boolean;
  onClose: () => void;
  users: UserRow[];
  /** After the change. `failed` holds the accounts that were left as they were. */
  onDone?: (result: BulkResult) => void;
}

/** Adds one account or a selection to a group. */
export function AddToGroupDialog({ isOpen, onClose, users, onDone }: UsersDialogProps) {
  const { run } = useUserBulk();
  const [group, setGroup] = useState<DirectoryEntry | null>(null);
  const missing = group ? users.filter((user) => !user.memberOf.some((dn) => isSameDn(dn, group.dn))) : users;
  const members = users.length - missing.length;

  const submit = async () => {
    if (!group) return;
    const result = await run(missing, { action: 'addToGroup', groupDn: group.dn }, {
      done: `added to ${group.name}`,
      undo: (changed) => run(changed, { action: 'removeFromGroup', groupDn: group.dn }, { done: `removed from ${group.name}` }),
    });
    onDone?.(result);
    onClose();
  };

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title={`Add ${nameUsers(users)} to a group`}
      submitLabel="Add to group"
      canSubmit={!!group && missing.length > 0}
      onSubmit={submit}
    >
      <DirectoryPicker autoFocus label="Group" kinds={['group']} value={group} onChange={setGroup} />
      <p className="mt-1.5 min-h-4 text-xs text-[var(--color-text-secondary)]">
        {members > 0 && (missing.length === 0 ? (users.length === 1 ? 'Already a member.' : 'All of them are members already.') : `${members} of them ${members === 1 ? 'is a member' : 'are members'} already.`)}
      </p>
    </FormDialog>
  );
}

/** Moves one account or a selection to another OU. */
export function MoveDialog({ isOpen, onClose, users, onDone }: UsersDialogProps) {
  const { run } = useUserBulk();
  const [target, setTarget] = useState<DirectoryEntry | null>(null);
  const from = [...new Set(users.map((user) => parentDn(user.dn)))];
  const moving = target ? users.filter((user) => !isSameDn(parentDn(user.dn), target.dn)) : users;

  const submit = async () => {
    if (!target) return;
    const result = await run(moving, { action: 'move', targetOU: target.dn }, {
      done: `moved to ${containerPath(target.dn)}`,
      undo: async (changed) => {
        for (const place of from) {
          const back = changed.filter((user) => parentDn(user.dn) === place).map((user) => ({ ...user, dn: `${rdnOf(user.dn)},${target.dn}` }));
          if (back.length > 0) await run(back, { action: 'move', targetOU: place }, { done: `moved back to ${containerPath(place)}` });
        }
      },
    });
    onDone?.(result);
    onClose();
  };

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title={`Move ${nameUsers(users)}`}
      description={`Now in ${from.length === 1 ? containerPath(from[0]) : `${from.length} OUs`}. Other Group Policies may apply.`}
      submitLabel={users.length === 1 ? 'Move user' : 'Move users'}
      canSubmit={!!target && moving.length > 0}
      onSubmit={submit}
    >
      <DirectoryPicker autoFocus label="Move to" kinds={['ou']} value={target} onChange={setTarget} />
      <p className="mt-1.5 min-h-4 text-xs text-[var(--color-text-secondary)]">{moving.length === 0 && 'Already there.'}</p>
    </FormDialog>
  );
}
