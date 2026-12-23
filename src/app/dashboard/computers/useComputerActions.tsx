'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import MoveComputersDialog from '@/components/computers/MoveComputersDialog';
import { isDomainController, isTierZeroComputer } from '@/components/computers/computer-type';
import type { ComputerAction } from '@/components/computers/useComputerRights';
import { useToast } from '@/components/ui';
import { requestLeave, useConfirm, useDialog } from '@/hooks';
import { UNDO_TOAST } from '@/hooks/useBulkRun';
import { errorMessage, useDeleteComputer, useSetComputerEnabled } from '@/lib/query';
import type { ComputerRow } from '@/lib/types/dto';
import { returnFocusToList } from '@/lib/utils/return-focus';

/**
 * What can be done with one computer, from its row and the inspector. What can
 * be taken back runs at once, the rest asks. Render `dialogs` once.
 */
export function useComputerActions({ openDn, onDeleted, onMoved }: {
  openDn: string | undefined;
  onDeleted: (computer: ComputerRow) => void;
  /** With the computer as it was: its DN does not exist any more. */
  onMoved: (computer: ComputerRow) => void;
}) {
  const { addToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const setEnabled = useSetComputerEnabled();
  const remove = useDeleteComputer();
  const move = useDialog<ComputerRow>();
  const [running, setRunning] = useState<{ dn: string; action: ComputerAction } | null>(null);
  const [failure, setFailure] = useState<{ dn: string; message: string } | null>(null);

  const switchTo = async (computer: ComputerRow, enabled: boolean, isUndo = false) => {
    await setEnabled.mutateAsync({ dn: computer.dn, enabled });
    addToast('success', `${computer.name} ${enabled ? 'enabled' : 'disabled'}`, isUndo ? undefined : {
      ...UNDO_TOAST,
      about: [computer.dn],
      action: { label: 'Undo', onClick: () => void atOnce(computer, !enabled, true) },
    });
  };

  /** Without a question. What fails is said in the inspector of the computer, or else in a message. */
  async function atOnce(computer: ComputerRow, enabled: boolean, isUndo = false) {
    setRunning({ dn: computer.dn, action: enabled ? 'enable' : 'disable' });
    setFailure(null);
    try {
      await switchTo(computer, enabled, isUndo);
    } catch (error) {
      if (computer.dn === openDn) setFailure({ dn: computer.dn, message: errorMessage(error) });
      else addToast('error', errorMessage(error), { title: `${computer.name} was not changed` });
    } finally {
      setRunning(null);
      // "Undo" goes with its message, and the focus with it.
      returnFocusToList();
    }
  }

  const toggle = (computer: ComputerRow, enabled: boolean) => {
    if (!isTierZeroComputer(computer)) return void atOnce(computer, enabled);
    const what = isDomainController(computer) ? 'a domain controller' : 'a Tier-0 computer';
    void confirm({
      title: `${enabled ? 'Enable' : 'Disable'} ${computer.name}?`,
      body: enabled
        ? `This is ${what}. It takes part in the domain again.`
        : `This is ${what}. Disabled, it cannot replicate or sign anybody in, and what depends on it stops working.`,
      confirmLabel: enabled ? 'Enable computer' : 'Disable computer',
      action: () => switchTo(computer, enabled),
    });
  };

  const askToDelete = async (computer: ComputerRow) => {
    const isTier0 = isTierZeroComputer(computer);
    const isDone = await confirm({
      title: `Delete ${computer.name}?`,
      body: `${isTier0 ? 'This is a Tier-0 computer. ' : ''}Its account and group memberships are deleted from Active Directory, and nobody can sign in to it with a domain account until it joins the domain again. This cannot be undone.`,
      confirmLabel: 'Delete computer',
      tone: 'danger',
      name: computer.name,
      typed: isTier0,
      action: async (confirmName) => {
        await remove.mutateAsync({ dn: computer.dn, confirmName });
        onDeleted(computer);
      },
    });
    if (isDone) addToast('success', `${computer.name} deleted`);
  };

  const perform = (action: ComputerAction, computer: ComputerRow) => {
    if (action === 'move') return move.open(computer);
    if (action !== 'delete') return toggle(computer, action === 'enable');
    // Unsaved changes of the open computer would go with it.
    return computer.dn === openDn ? void requestLeave(() => void askToDelete(computer)) : void askToDelete(computer);
  };
  const latest = useRef(perform);
  useEffect(() => {
    latest.current = perform;
  });
  /** Stable, so that the rows of the list are not drawn again. */
  const run = useCallback((action: ComputerAction, computer: ComputerRow) => latest.current(action, computer), []);

  const dialogs = (
    <>
      {confirmDialog}
      {move.item && <MoveComputersDialog key={move.key} isOpen={move.isOpen} onClose={move.close} computers={[move.item]} onDone={() => onMoved(move.item!)} />}
    </>
  );

  return { run, running, failure, dialogs };
}
