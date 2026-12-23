'use client';

import { useMemo } from 'react';
import { KeyRound, MoreHorizontal } from 'lucide-react';
import { DateTime, DropdownMenu, IconButton, StatusBadge, Tier0Badge, Tooltip, type TableColumn } from '@/components/ui';
import UserActionItems from '@/components/users/UserActionItems';
import type { UserAction, UserRights } from '@/components/users/useUserRights';
import type { UserRow } from '@/lib/types/dto';
import { isTierZeroUser } from '@/lib/utils/tier0';
import { USER_COLUMNS } from './columns';

const NONE = <span className="text-[var(--color-text-tertiary)]">—</span>;

/** The cells of the list. `onAction` must be stable: every row is drawn again when the columns change. */
export function useUserColumns(rights: UserRights, onAction: (action: UserAction, user: UserRow) => void): TableColumn<UserRow>[] {
  return useMemo(() => {
    const cells: Record<string, TableColumn<UserRow>['render']> = {
      displayName: (_value, user) => (
        <span className="inline-flex max-w-full items-center gap-2 align-middle">
          <span className={user.enabled ? 'truncate' : 'truncate font-normal text-[var(--color-text-secondary)]'} title={user.name}>
            {user.name}
          </span>
          {isTierZeroUser(user) && <Tier0Badge />}
        </span>
      ),
      title: (value) => (value ? <span title={value}>{value}</span> : NONE),
      samAccountName: (value) => <span className="font-mono text-xs">{value}</span>,
      mail: (value) => (value ? <span title={value}>{value}</span> : NONE),
      accountState: (state) => <StatusBadge status={state} />,
      lastLogon: (value) =>
        value ? <DateTime value={value} /> : <span title="The directory has no logon on record" className="text-[var(--color-text-tertiary)]">—</span>,
      actions: (_value, user) => (
        <span className="inline-flex items-center gap-0.5">
          <Tooltip content={rights.reason('reset-password', user) ?? 'Reset password'}>
            <IconButton
              variant="ghost"
              size="sm"
              className="max-md:hidden pointer-coarse:hidden"
              icon={<KeyRound aria-hidden="true" />}
              aria-label={`Reset password of ${user.name}`}
              aria-disabled={rights.reason('reset-password', user) ? true : undefined}
              onClick={() => rights.reason('reset-password', user) || onAction('reset-password', user)}
            />
          </Tooltip>
          <DropdownMenu
            align="end"
            aria-label={`Actions for ${user.name}`}
            trigger={<IconButton variant="ghost" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label={`Actions for ${user.name}`} />}
          >
            <UserActionItems user={user} rights={rights} onAction={onAction} />
          </DropdownMenu>
        </span>
      ),
    };
    const isReader = !rights.offers('move') && !rights.offers('reset-password');
    return USER_COLUMNS.filter(({ key }) => !(isReader && key === 'actions')).map((column) => ({ ...column, render: cells[column.key] }));
  }, [rights, onAction]);
}
