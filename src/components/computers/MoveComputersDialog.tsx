'use client';

import MoveObjectsDialog, { type MoveObjectsDialogProps } from '@/components/directory/MoveObjectsDialog';
import type { ComputerRow } from '@/lib/types/dto';
import { isDomainController } from './computer-type';
import { countComputers, useComputerBulk } from './useComputerBulk';

type MoveComputersDialogProps = Pick<MoveObjectsDialogProps<ComputerRow>, 'isOpen' | 'onClose' | 'onDone'> & {
  computers: ComputerRow[];
  /** Computers that do not exist any more. */
  onGone?: (dns: string[]) => void;
};

/** Moves one computer or a selection to another OU. */
export default function MoveComputersDialog({ computers, onGone, ...props }: MoveComputersDialogProps) {
  const { run } = useComputerBulk(onGone);
  const isOne = computers.length === 1;
  return (
    <MoveObjectsDialog
      {...props}
      rows={computers}
      what={isOne ? computers[0].name : countComputers(computers.length)}
      submitLabel={isOne ? 'Move computer' : 'Move computers'}
      warning={
        computers.some(isDomainController)
          ? `${isOne ? 'This is a domain controller' : 'A domain controller is among them'}. Outside the OU Domain Controllers it loses the security policies made for it.`
          : undefined
      }
      run={run}
    />
  );
}
