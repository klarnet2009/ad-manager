'use client';

import { useMemo } from 'react';
import { Clock } from 'lucide-react';
import { StatusBadge, type TableColumn } from '@/components/ui';
import type { UserAction, UserRights } from '@/components/users/useUserRights';
import type { PasswordRow, UserRow } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { useUserColumns } from '../users/useUserColumns';
import { PASSWORD_COLUMNS } from './columns';
import { timeLeft } from './time-left';

/** One hue, three strengths: a pill for what no longer works, amber for this week, plain text for the rest. */
function TimeLeft({ expiresAt }: { expiresAt: string | null }) {
  const left = timeLeft(expiresAt);
  if (!left) return <span className="text-[var(--color-text-tertiary)]">—</span>;
  if (left.urgency === 'expired') {
    return (
      <span className="inline-flex items-center gap-2">
        <StatusBadge status="expired" />
        <span className="text-[var(--color-text-tertiary)] max-md:hidden">{left.text}</span>
      </span>
    );
  }
  if (left.urgency === 'today') {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--color-tint-warning-text)]">
        <Clock className="size-3.5" aria-hidden="true" />
        {left.text}
      </span>
    );
  }
  return left.urgency === 'soon' ? <span className="text-[var(--color-tint-warning-text)]">{left.text}</span> : left.text;
}

/** The cells of the list. Name, username, email and the actions are those of the users page. */
export function usePasswordColumns(rights: UserRights, onAction: (action: UserAction, user: UserRow) => void): TableColumn<PasswordRow>[] {
  const userColumns = useUserColumns(rights, onAction);
  return useMemo(() => {
    const ofUsers = new Map(userColumns.map((column) => [column.key, column.render]));
    const cells: Record<string, TableColumn<PasswordRow>['render']> = {
      displayName: (value, user, index) => (
        <span className="inline-flex max-w-full items-center gap-2">
          <span className="min-w-0">{ofUsers.get('displayName')?.(value, user, index)}</span>
          {user.accountState === 'locked' && <StatusBadge status="locked" size="xs" />}
        </span>
      ),
      daysUntilExpiry: (_value, user) => <TimeLeft expiresAt={user.passwordExpiresAt} />,
      // The exact time: how far away it is stands beside it.
      passwordExpires: (_value, user) => formatDateTime(user.passwordExpiresAt),
      passwordLastSet: (_value, user) => formatDateTime(user.pwdLastSet),
    };
    return PASSWORD_COLUMNS.filter(({ key }) => key !== 'actions' || ofUsers.has('actions')).map((column) => ({
      ...column,
      render: cells[column.key] ?? ofUsers.get(column.key),
    }));
  }, [userColumns]);
}
