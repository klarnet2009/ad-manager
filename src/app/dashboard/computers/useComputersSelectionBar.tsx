'use client';

import MoveComputersDialog from '@/components/computers/MoveComputersDialog';
import { isDomainController, isTierZeroComputer } from '@/components/computers/computer-type';
import { countComputers, useComputerBulk } from '@/components/computers/useComputerBulk';
import type { ComputerRights } from '@/components/computers/useComputerRights';
import { DropdownMenuItem, SelectionAction, SelectionBar, useToast } from '@/components/ui';
import { useConfirm, useDialog, type Selection } from '@/hooks';
import type { BulkResult } from '@/lib/query';
import type { ComputerRow } from '@/lib/types/dto';

/** So many names are read before pressing the button. */
const NAMES_SHOWN = 6;

interface ComputersSelectionBarOptions {
  selection: Selection;
  computers: ComputerRow[];
  total: number | undefined;
  onSelectAll: () => void;
  isSelectingAll: boolean;
  rights: ComputerRights;
  onExport?: () => void;
  isExporting: boolean;
  /** The delete of a single computer, which can ask for the name of a protected one. */
  onDeleteOne: (computer: ComputerRow) => void;
}

/**
 * What can be done with the selected computers. What failed stays selected.
 * Render `dialogs` beside the bar, always, because the bar goes with the selection.
 */
export function useComputersSelectionBar({ selection, computers, total, onSelectAll, isSelectingAll, rights, onExport, isExporting, onDeleteOne }: ComputersSelectionBarOptions) {
  const { addToast } = useToast();
  const { run, isRunning } = useComputerBulk(selection.remove);
  const { confirm, confirmDialog } = useConfirm();
  const move = useDialog<ComputerRow[]>();

  const enabled = computers.filter((computer) => computer.enabled);
  const disabled = computers.filter((computer) => !computer.enabled);
  const keepFailed = (result: BulkResult) => selection.set(result.failed.filter((item) => item.code !== 'not_found').map((item) => item.dn));

  const setEnabled = async (targets: ComputerRow[], on: boolean) => {
    const action = on ? 'enable' : 'disable';
    const change = () =>
      run(targets, { action }, {
        done: `${action}d`,
        undo: (changed) => run(changed, { action: on ? 'disable' : 'enable' }, { done: on ? 'disabled' : 'enabled' }),
      }).then(keepFailed);
    const tier0 = targets.filter(isTierZeroComputer);
    if (tier0.length === 0) {
      return change().catch((error: Error) => addToast('error', error.message, { title: `Nothing was ${action}d` }));
    }
    await confirm({
      title: `${on ? 'Enable' : 'Disable'} ${countComputers(targets.length)}?`,
      body: `Among them ${tier0.length === 1 ? 'is a computer' : `are ${tier0.length} computers`} that the domain depends on: ${names(tier0)}.`,
      confirmLabel: `${on ? 'Enable' : 'Disable'} ${countComputers(targets.length)}`,
      action: change,
    });
  };

  const remove = async () => {
    const targets = computers.filter((computer) => !isTierZeroComputer(computer));
    const skipped = computers.length - targets.length;
    if (computers.length === 1 && !isDomainController(computers[0])) return onDeleteOne(computers[0]);
    if (targets.length === 0) return addToast('info', 'Demote domain controllers instead, and delete other Tier-0 computers one at a time.');
    await confirm({
      title: `Delete ${countComputers(targets.length)}?`,
      body: (
        <>
          <p>{names(targets)}. The accounts are deleted from Active Directory, and nobody can sign in to these computers with a domain account until they join the domain again. This cannot be undone.</p>
          {skipped > 0 && <p className="mt-2">{skipped === 1 ? 'One Tier-0 computer is' : `${skipped} Tier-0 computers are`} left out.</p>}
        </>
      ),
      confirmLabel: `Delete ${countComputers(targets.length)}`,
      tone: 'danger',
      action: () => run(targets, { action: 'delete' }, { done: 'deleted' }).then(keepFailed),
    });
  };

  const reason = computers.some(rights.isProtected) ? 'Tier-0 computers are selected, and they need an administrator' : undefined;
  const canEnable = rights.offers('enable') && disabled.length > 0;
  const canDisable = rights.offers('disable') && enabled.length > 0;

  const bar = (
    <SelectionBar
      count={computers.length}
      onClear={selection.clear}
      total={total}
      onSelectAll={onSelectAll}
      isSelectingAll={isSelectingAll}
      menu={
        <>
          {/* On a phone only Delete has room beside the menu. */}
          {canEnable && <DropdownMenuItem className="md:hidden" disabledReason={reason} disabled={isRunning} onSelect={() => void setEnabled(disabled, true)}>Enable</DropdownMenuItem>}
          {canDisable && <DropdownMenuItem className="md:hidden" disabledReason={reason} disabled={isRunning} onSelect={() => void setEnabled(enabled, false)}>Disable</DropdownMenuItem>}
          {rights.offers('move') && <DropdownMenuItem disabledReason={reason} onSelect={() => move.open(computers)}>Move to OU</DropdownMenuItem>}
          {onExport && <DropdownMenuItem disabled={isExporting} onSelect={onExport}>Export CSV</DropdownMenuItem>}
        </>
      }
    >
      {rights.offers('move') && <SelectionAction minor disabledReason={reason} onClick={() => move.open(computers)}>Move</SelectionAction>}
      {canEnable && <SelectionAction className="max-md:hidden" disabledReason={reason} disabled={isRunning} onClick={() => void setEnabled(disabled, true)}>Enable</SelectionAction>}
      {canDisable && <SelectionAction className="max-md:hidden" disabledReason={reason} disabled={isRunning} onClick={() => void setEnabled(enabled, false)}>Disable</SelectionAction>}
      {onExport && <SelectionAction minor isLoading={isExporting} onClick={onExport}>Export</SelectionAction>}
      {rights.offers('delete') && <SelectionAction danger onClick={() => void remove()}>Delete</SelectionAction>}
    </SelectionBar>
  );
  const dialogs = (
    <>
      {confirmDialog}
      {move.item && <MoveComputersDialog key={move.key} isOpen={move.isOpen} onClose={move.close} computers={move.item} onDone={keepFailed} onGone={selection.remove} />}
    </>
  );
  return { bar, dialogs };
}

function names(computers: ComputerRow[]): string {
  const shown = computers.slice(0, NAMES_SHOWN).map((computer) => computer.name);
  const more = computers.length - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(', ');
}
