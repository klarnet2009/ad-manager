'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui';
import { AddToGroupDialog, MoveDialog } from '@/components/users/GroupAndMoveDialogs';
import CloneGroupsDialog from '@/components/users/CloneGroupsDialog';
import ResetPasswordDialog from '@/components/users/ResetPasswordDialog';
import { UNDO_TOAST } from '@/components/users/useUserBulk';
import type { UserAction } from '@/components/users/useUserRights';
import { requestLeave, useConfirm, useDialog } from '@/hooks';
import { errorMessage, useDeleteUser, useSetUserEnabled, useUnlockUser } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { isTierZeroUser } from '@/lib/utils/tier0';

/**
 * What can be done with one account, from its row, the inspector and the search.
 * What can be taken back runs at once, the rest asks. Render `dialogs` once.
 */
export function useUserActions({ openDn, onDeleted, onMoved }: {
  openDn: string | undefined;
  onDeleted: (user: UserRow) => void;
  /** With the account as it was: its DN does not exist any more. */
  onMoved: (user: UserRow) => void;
}) {
  const { addToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const setEnabled = useSetUserEnabled();
  const unlock = useUnlockUser();
  const remove = useDeleteUser();
  const reset = useDialog<UserRow>();
  const clone = useDialog<UserRow>();
  const move = useDialog<UserRow>();
  const addToGroup = useDialog<UserRow>();
  const [running, setRunning] = useState<{ dn: string; action: UserAction } | null>(null);
  const [failure, setFailure] = useState<{ dn: string; message: string } | null>(null);

  /** Without a question. What fails is said in the inspector of the account, or else in a message. */
  const atOnce = async (user: UserRow, action: UserAction, work: () => Promise<void>) => {
    setRunning({ dn: user.dn, action });
    setFailure(null);
    try {
      await work();
    } catch (error) {
      if (user.dn === openDn) setFailure({ dn: user.dn, message: errorMessage(error) });
      else addToast('error', errorMessage(error), { title: `${user.name} was not changed` });
    } finally {
      setRunning(null);
      // "Unlock" is gone after its work, and the focus with it.
      setTimeout(() => {
        if (document.activeElement === document.body) document.querySelector<HTMLElement>('[data-inspector] h2')?.focus();
      });
    }
  };

  const switchTo = async (user: UserRow, enabled: boolean, isUndo = false) => {
    await setEnabled.mutateAsync({ dn: user.dn, enabled });
    addToast('success', `${user.name} ${enabled ? 'enabled' : 'disabled'}`, isUndo ? undefined : {
      ...UNDO_TOAST,
      about: [user.dn],
      action: { label: 'Undo', onClick: () => void atOnce(user, enabled ? 'disable' : 'enable', () => switchTo(user, !enabled, true)) },
    });
  };

  const toggle = (user: UserRow, enabled: boolean) => {
    if (!isTierZeroUser(user)) return void atOnce(user, enabled ? 'enable' : 'disable', () => switchTo(user, enabled));
    void confirm({
      title: `${enabled ? 'Enable' : 'Disable'} ${user.name}?`,
      body: enabled
        ? 'This is a Tier-0 account. Whoever knows its password controls the domain again.'
        : 'This is a Tier-0 account. It cannot be used to manage the domain until it is enabled again.',
      confirmLabel: enabled ? 'Enable user' : 'Disable user',
      action: () => switchTo(user, enabled),
    });
  };

  const askToDelete = async (user: UserRow) => {
    const isTier0 = isTierZeroUser(user);
    const isDone = await confirm({
      title: `Delete ${user.name}?`,
      body: (
        <>
          {isTier0 && 'This is a Tier-0 account: it controls the domain. '}
          The account <strong className="font-mono">{user.samAccountName}</strong>, its group memberships and its permissions are deleted from Active Directory. This cannot be undone.
        </>
      ),
      confirmLabel: 'Delete user',
      tone: 'danger',
      name: user.samAccountName,
      typed: isTier0,
      action: async (confirmName) => {
        await remove.mutateAsync({ dn: user.dn, confirmName });
        onDeleted(user);
      },
    });
    if (isDone) addToast('success', `${user.name} deleted`);
  };

  const perform = (action: UserAction, user: UserRow) => {
    switch (action) {
      case 'reset-password':
        return reset.open(user);
      case 'unlock':
        return void atOnce(user, action, async () => {
          await unlock.mutateAsync({ dn: user.dn });
          addToast('success', `${user.name} unlocked`);
        });
      case 'enable':
      case 'disable':
        return toggle(user, action === 'enable');
      case 'add-to-group':
        return addToGroup.open(user);
      case 'clone':
        return clone.open(user);
      case 'move':
        return move.open(user);
      case 'delete':
        // Unsaved changes of the open account would go with it.
        return user.dn === openDn ? requestLeave(() => void askToDelete(user)) : void askToDelete(user);
    }
  };
  const latest = useRef(perform);
  useEffect(() => {
    latest.current = perform;
  });
  /** Stable, so that the rows of the list are not drawn again. */
  const run = useCallback((action: UserAction, user: UserRow) => latest.current(action, user), []);

  const dialogs = (
    <>
      {confirmDialog}
      {reset.item && <ResetPasswordDialog key={`reset-${reset.key}`} isOpen={reset.isOpen} onClose={reset.close} user={reset.item} />}
      {clone.item && <CloneGroupsDialog key={`clone-${clone.key}`} isOpen={clone.isOpen} onClose={clone.close} user={clone.item} />}
      {move.item && <MoveDialog key={`move-${move.key}`} isOpen={move.isOpen} onClose={move.close} users={[move.item]} onDone={() => onMoved(move.item!)} />}
      {addToGroup.item && <AddToGroupDialog key={`group-${addToGroup.key}`} isOpen={addToGroup.isOpen} onClose={addToGroup.close} users={[addToGroup.item]} />}
    </>
  );

  return { run, running, failure, dialogs };
}
