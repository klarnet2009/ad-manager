'use client';

import { DropdownMenuItem, SelectionAction, SelectionBar, useToast } from '@/components/ui';
import { AddToGroupDialog, MoveDialog } from '@/components/users/GroupAndMoveDialogs';
import { countUsers, useUserBulk } from '@/components/users/useUserBulk';
import type { UserRights } from '@/components/users/useUserRights';
import { useConfirm, useDialog, type Selection } from '@/hooks';
import type { BulkResult } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { isTierZeroUser } from '@/lib/utils/tier0';

/** So many names are read before pressing Delete. */
const NAMES_SHOWN = 6;

interface UsersSelectionBarOptions {
  selection: Selection;
  users: UserRow[];
  total: number | undefined;
  onSelectAll: () => void;
  isSelectingAll: boolean;
  rights: UserRights;
  onExport?: () => void;
  isExporting: boolean;
  /** The delete of a single account, which can ask for the name of a protected one. */
  onDeleteOne: (user: UserRow) => void;
}

/**
 * What can be done with the selected accounts. What failed stays selected. The
 * bar goes with the selection; render `dialogs` beside it, always, so that they
 * can close in peace.
 */
export function useUsersSelectionBar({ selection, users, total, onSelectAll, isSelectingAll, rights, onExport, isExporting, onDeleteOne }: UsersSelectionBarOptions) {
  const { addToast } = useToast();
  const { run, isRunning } = useUserBulk(selection.remove);
  const { confirm, confirmDialog } = useConfirm();
  const move = useDialog<UserRow[]>();
  const addToGroup = useDialog<UserRow[]>();

  const enabled = users.filter((user) => user.enabled);
  const disabled = users.filter((user) => !user.enabled);
  // An account that was deleted by somebody else has no row any more, so nobody could take it out of the selection.
  const keepFailed = (result: BulkResult) => selection.set(result.failed.filter((item) => item.code !== 'not_found').map((item) => item.dn));

  const setEnabled = async (targets: UserRow[], on: boolean) => {
    const action = on ? 'enable' : 'disable';
    const change = () =>
      run(targets, { action }, {
        done: `${action}d`,
        undo: (changed) => run(changed, { action: on ? 'disable' : 'enable' }, { done: on ? 'disabled' : 'enabled' }),
      }).then(keepFailed);
    const tier0 = targets.filter(isTierZeroUser);
    if (tier0.length === 0) {
      return change().catch((error: Error) => addToast('error', error.message, { title: `Nothing was ${action}d` }));
    }
    await confirm({
      title: `${on ? 'Enable' : 'Disable'} ${countUsers(targets.length)}?`,
      body: `Among them ${tier0.length === 1 ? 'is a Tier-0 account' : `are ${tier0.length} Tier-0 accounts`}, which control the domain: ${names(tier0)}.`,
      confirmLabel: `${on ? 'Enable' : 'Disable'} ${countUsers(targets.length)}`,
      action: change,
    });
  };

  const remove = async () => {
    if (users.length === 1) return onDeleteOne(users[0]);
    const targets = users.filter((user) => !isTierZeroUser(user));
    const skipped = users.length - targets.length;
    if (targets.length === 0) return addToast('info', 'Delete Tier-0 accounts one at a time.');
    await confirm({
      title: `Delete ${countUsers(targets.length)}?`,
      body: (
        <>
          <p>{names(targets)}. The accounts and their permissions are deleted from Active Directory. This cannot be undone.</p>
          {skipped > 0 && <p className="mt-2">{skipped === 1 ? 'One Tier-0 account is' : `${skipped} Tier-0 accounts are`} left out. Delete these one at a time.</p>}
        </>
      ),
      confirmLabel: `Delete ${countUsers(targets.length)}`,
      tone: 'danger',
      action: () => run(targets, { action: 'delete' }, { done: 'deleted' }).then(keepFailed),
    });
  };

  const protectedReason = users.some(rights.isProtected) ? 'Tier-0 accounts are selected, and they need an administrator' : undefined;
  const groupReason = rights.can('canManageSecurityGroups') ? undefined : 'Only administrators can change group membership';

  const canEnable = rights.offers('enable') && disabled.length > 0;
  const canDisable = rights.offers('disable') && enabled.length > 0;

  const bar = (
    <SelectionBar
      count={users.length}
      onClear={selection.clear}
      total={total}
      onSelectAll={onSelectAll}
      isSelectingAll={isSelectingAll}
      menu={
        <>
          {/* On a phone only Delete has room beside the menu. */}
          {rights.offers('add-to-group') && <DropdownMenuItem className="md:hidden" disabledReason={groupReason} onSelect={() => addToGroup.open(users)}>Add to group</DropdownMenuItem>}
          {canEnable && <DropdownMenuItem className="md:hidden" disabledReason={protectedReason} disabled={isRunning} onSelect={() => void setEnabled(disabled, true)}>Enable</DropdownMenuItem>}
          {canDisable && <DropdownMenuItem className="md:hidden" disabledReason={protectedReason} disabled={isRunning} onSelect={() => void setEnabled(enabled, false)}>Disable</DropdownMenuItem>}
          {rights.offers('move') && <DropdownMenuItem disabledReason={protectedReason} onSelect={() => move.open(users)}>Move to OU</DropdownMenuItem>}
          {onExport && <DropdownMenuItem disabled={isExporting} onSelect={onExport}>Export CSV</DropdownMenuItem>}
        </>
      }
    >
        {rights.offers('add-to-group') && <SelectionAction className="max-md:hidden" disabledReason={groupReason} onClick={() => addToGroup.open(users)}>Add to group</SelectionAction>}
        {rights.offers('move') && <SelectionAction minor disabledReason={protectedReason} onClick={() => move.open(users)}>Move</SelectionAction>}
        {canEnable && <SelectionAction className="max-md:hidden" disabledReason={protectedReason} disabled={isRunning} onClick={() => void setEnabled(disabled, true)}>Enable</SelectionAction>}
        {canDisable && <SelectionAction className="max-md:hidden" disabledReason={protectedReason} disabled={isRunning} onClick={() => void setEnabled(enabled, false)}>Disable</SelectionAction>}
        {onExport && <SelectionAction minor isLoading={isExporting} onClick={onExport}>Export</SelectionAction>}
        {rights.offers('delete') && <SelectionAction danger onClick={() => void remove()}>Delete</SelectionAction>}
      </SelectionBar>
  );
  const dialogs = (
    <>
      {confirmDialog}
      {move.item && <MoveDialog key={`move-${move.key}`} isOpen={move.isOpen} onClose={move.close} users={move.item} onDone={keepFailed} onGone={selection.remove} />}
      {addToGroup.item && <AddToGroupDialog key={`group-${addToGroup.key}`} isOpen={addToGroup.isOpen} onClose={addToGroup.close} users={addToGroup.item} onDone={keepFailed} onGone={selection.remove} />}
    </>
  );
  return { bar, dialogs };
}

function names(users: UserRow[]): string {
  const shown = users.slice(0, NAMES_SHOWN).map((user) => user.name);
  const more = users.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}
