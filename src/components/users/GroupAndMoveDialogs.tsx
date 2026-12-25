'use client';

import { useState } from 'react';
import DirectoryPicker, { type DirectoryEntry } from '@/components/directory/DirectoryPicker';
import MoveObjectsDialog from '@/components/directory/MoveObjectsDialog';
import { FormDialog } from '@/components/ui';
import type { BulkResult } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { isSameDn } from '@/lib/utils/dn-scope';
import { nameUsers, useUserBulk } from './useUserBulk';

export interface UsersDialogProps {
  isOpen: boolean;
  onClose: () => void;
  users: UserRow[];
  /** After the change. `failed` holds the accounts that were left as they were. */
  onDone?: (result: BulkResult) => void;
  /** The DNs of accounts that turned out not to exist any more, also when nothing was changed. */
  onGone?: (dns: string[]) => void;
}

/** Adds one account or a selection to a group. */
export function AddToGroupDialog({ isOpen, onClose, users, onDone, onGone }: UsersDialogProps) {
  const { run } = useUserBulk(onGone);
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
export function MoveDialog({ users, onGone, ...props }: UsersDialogProps) {
  const { run } = useUserBulk(onGone);
  return <MoveObjectsDialog {...props} rows={users} what={nameUsers(users)} submitLabel={users.length === 1 ? 'Move user' : 'Move users'} run={run} />;
}
