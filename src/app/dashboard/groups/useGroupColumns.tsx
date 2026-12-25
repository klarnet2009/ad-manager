'use client';

import { useMemo } from 'react';
import { Download, MoreHorizontal, Trash2, UserPlus } from 'lucide-react';
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, IconButton, Tier0Badge, type TableColumn } from '@/components/ui';
import { GroupIcon, PRIMARY_NOT_COUNTED, SCOPE_LABELS, memberCountText } from '@/components/groups/group-text';
import type { GroupAction, GroupRights } from '@/components/groups/useGroupRights';
import type { GroupRow } from '@/lib/types/dto';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import { GROUP_COLUMNS } from './columns';

/** The cells of the list. `onAction` must be stable: every row is drawn again when the columns change. */
export function useGroupColumns(rights: GroupRights, onAction: (action: GroupAction, group: GroupRow) => void): TableColumn<GroupRow>[] {
  return useMemo(() => {
    const canDelete = rights.offers('delete');
    const item = (action: GroupAction, group: GroupRow, label: string, icon: React.ReactNode) =>
      rights.offers(action) && (
        <DropdownMenuItem icon={icon} variant={action === 'delete' ? 'danger' : undefined} disabledReason={rights.reason(action, group)} onSelect={() => onAction(action, group)}>
          {label}
        </DropdownMenuItem>
      );
    const cells: Record<string, TableColumn<GroupRow>['render']> = {
      name: (name, group) => (
        <span className="inline-flex max-w-full items-center gap-2 align-middle">
          <GroupIcon type={group.groupType} className="size-4 shrink-0 text-[var(--color-text-tertiary)]" />
          <span className="truncate" title={name}>{name}</span>
          {isTierZeroGroup(group.dn) && <Tier0Badge />}
        </span>
      ),
      description: (text, group) =>
        text ? (
          <span title={text}>{text}</span>
        ) : (
          <>
            <span className="text-[var(--color-text-tertiary)] max-md:hidden">—</span>
            <span className="md:hidden">{group.groupType} · {SCOPE_LABELS[group.groupScope]}</span>
          </>
        ),
      groupScope: (scope: GroupRow['groupScope']) => SCOPE_LABELS[scope],
      memberCount: (count, group) =>
        group.hasPrimaryMembers && count === 0 ? (
          <span title={PRIMARY_NOT_COUNTED} className="text-[var(--color-text-tertiary)]">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{PRIMARY_NOT_COUNTED}</span>
          </span>
        ) : (
          <span title={group.hasPrimaryMembers ? PRIMARY_NOT_COUNTED : undefined} className={count === 0 ? 'text-[var(--color-text-tertiary)]' : undefined}>
            {memberCountText(group)}
            <span className="sr-only md:hidden"> {count === 1 ? 'member' : 'members'}</span>
          </span>
        ),
      actions: (_value, group) => (
        <DropdownMenu
          align="end"
          aria-label={`Actions for ${group.name}`}
          trigger={<IconButton variant="ghost" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label={`Actions for ${group.name}`} />}
        >
          {item('add-members', group, 'Add members', <UserPlus />)}
          {item('export-members', group, 'Export members', <Download />)}
          {canDelete && <DropdownMenuSeparator />}
          {item('delete', group, 'Delete', <Trash2 />)}
        </DropdownMenu>
      ),
    };
    const isReader = !rights.offers('add-members') && !rights.offers('export-members') && !canDelete;
    return GROUP_COLUMNS.filter(({ key }) => !(isReader && key === 'actions')).map((column) => ({ ...column, render: cells[column.key] }));
  }, [rights, onAction]);
}
