'use client';

import { useMemo } from 'react';
import { MoreHorizontal } from 'lucide-react';
import ComputerActionItems from '@/components/computers/ComputerActionItems';
import { COMPUTER_ICON, computerType, isTierZeroComputer } from '@/components/computers/computer-type';
import type { ComputerAction, ComputerRights } from '@/components/computers/useComputerRights';
import { DateTime, DropdownMenu, IconButton, StatusBadge, Tier0Badge, type TableColumn } from '@/components/ui';
import type { ComputerRow } from '@/lib/types/dto';
import { COMPUTER_COLUMNS } from './columns';

const NONE = <span className="text-[var(--color-text-tertiary)]">—</span>;
const text = (value: string) => (value ? <span title={value}>{value}</span> : NONE);

/** The cells of the list. `onAction` must be stable: every row is drawn again when the columns change. */
export function useComputerColumns(rights: ComputerRights, onAction: (action: ComputerAction, computer: ComputerRow) => void): TableColumn<ComputerRow>[] {
  return useMemo(() => {
    const cells: Record<string, TableColumn<ComputerRow>['render']> = {
      name: (_value, computer) => {
        const Icon = COMPUTER_ICON[computer.kind];
        const type = computerType(computer) ?? 'Type not known';
        return (
          <span className="inline-flex max-w-full items-center gap-2 align-middle">
            <span title={type} className="shrink-0 text-[var(--color-text-tertiary)]">
              <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span className="sr-only">{type}</span>
            </span>
            <span className={computer.enabled ? 'truncate' : 'truncate font-normal text-[var(--color-text-secondary)]'} title={computer.name}>
              {computer.name}
            </span>
            {isTierZeroComputer(computer) && <Tier0Badge />}
          </span>
        );
      },
      operatingSystem: (value: string, computer) => (
        <>
          <span className={value ? undefined : 'max-md:hidden'}>{text(value)}</span>
          {/* On a phone this is the second line, and a dash alone says nothing there. */}
          {!value && <span className="md:hidden">{computer.description || (computerType(computer) ?? 'Type not known')}</span>}
        </>
      ),
      dNSHostName: (_value, { dnsHostName }) => (dnsHostName ? <span className="font-mono text-xs" title={dnsHostName}>{dnsHostName}</span> : NONE),
      description: text,
      location: text,
      enabled: (enabled) => <StatusBadge status={enabled ? 'active' : 'disabled'} />,
      lastLogon: (value) =>
        value ? <DateTime value={value} /> : <span title="The directory has no logon on record" className="text-[var(--color-text-tertiary)]">—</span>,
      actions: (_value, computer) => (
        <DropdownMenu
          align="end"
          aria-label={`Actions for ${computer.name}`}
          trigger={<IconButton variant="ghost" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label={`Actions for ${computer.name}`} />}
        >
          <ComputerActionItems computer={computer} rights={rights} onAction={onAction} />
        </DropdownMenu>
      ),
    };
    const isReader = !rights.offers('move') && !rights.offers('disable');
    return COMPUTER_COLUMNS.filter(({ key }) => !(isReader && key === 'actions')).map((column) => ({ ...column, render: cells[column.key] }));
  }, [rights, onAction]);
}
