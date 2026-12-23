'use client';

import { CirclePlay, CircleSlash, FolderInput, Trash2 } from 'lucide-react';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui';
import type { ComputerRow } from '@/lib/types/dto';
import type { ComputerAction, ComputerRights } from './useComputerRights';

const LABELS: Record<ComputerAction, { label: string; icon: React.ReactNode }> = {
  enable: { label: 'Enable', icon: <CirclePlay /> },
  disable: { label: 'Disable', icon: <CircleSlash /> },
  move: { label: 'Move to OU', icon: <FolderInput /> },
  delete: { label: 'Delete', icon: <Trash2 /> },
};

/** What can be done with one computer, as menu items. `more` leaves out what the inspector has as buttons. */
export default function ComputerActionItems({ computer, rights, onAction, more = false }: {
  computer: ComputerRow;
  rights: ComputerRights;
  onAction: (action: ComputerAction, computer: ComputerRow) => void;
  more?: boolean;
}) {
  const item = (action: ComputerAction) =>
    rights.offers(action) && (
      <DropdownMenuItem
        key={action}
        icon={LABELS[action].icon}
        variant={action === 'delete' ? 'danger' : undefined}
        disabledReason={rights.reason(action, computer)}
        onSelect={() => onAction(action, computer)}
      >
        {LABELS[action].label}
      </DropdownMenuItem>
    );
  return (
    <>
      {!more && item(computer.enabled ? 'disable' : 'enable')}
      {!more && item('move')}
      {!more && rights.offers('delete') && <DropdownMenuSeparator />}
      {item('delete')}
    </>
  );
}
