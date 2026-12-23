'use client';

import { useToast } from '@/components/ui';
import { useBulkUsers, type BulkResult, type BulkUserAction } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';

export const UNDO_TOAST = { isPersistent: false, duration: 8000 };

export const countUsers = (count: number) => `${count.toLocaleString('en')} ${count === 1 ? 'user' : 'users'}`;
/** "Anna Bērziņa", or "3 users". */
export const nameUsers = (users: UserRow[]) => (users.length === 1 ? users[0].name : countUsers(users.length));

interface BulkOptions {
  /** For the message, after the names: "added to Sales Team". */
  done: string;
  /** Takes the action back for the accounts that it changed. */
  undo?: (changed: UserRow[]) => Promise<unknown>;
}

/**
 * One action on several accounts, with its message. It rejects when no account
 * was changed, so a dialog can stay open and say why. Read `failed` for the rest.
 */
export function useUserBulk() {
  const { addToast } = useToast();
  const { mutateAsync, isPending } = useBulkUsers();

  const run = async (users: UserRow[], action: BulkUserAction, { done, undo }: BulkOptions): Promise<BulkResult> => {
    const result = await mutateAsync({ dns: users.map((user) => user.dn), ...action });
    const failed = new Map(result.failed.map((item) => [item.dn.toLowerCase(), item.error]));
    const changed = users.filter((user) => !failed.has(user.dn.toLowerCase()));
    const reasons = users
      .filter((user) => failed.has(user.dn.toLowerCase()))
      .map((user) => `${user.name}: ${failed.get(user.dn.toLowerCase())}`);
    const shown = reasons.slice(0, 3).join('. ') + (reasons.length > 3 ? `. And ${reasons.length - 3} more.` : '');

    if (changed.length === 0) throw new Error(users.length === 1 ? result.failed[0]?.error : `No account was changed. ${shown}`);
    const takeBack = undo && {
      label: 'Undo',
      onClick: () => void undo(changed).catch((error: Error) => addToast('error', error.message, { title: 'Undo did not work' })),
    };
    if (reasons.length > 0) {
      addToast('warning', shown, { title: `${changed.length} of ${countUsers(users.length)} ${done}`, isPersistent: true, action: takeBack });
    } else {
      addToast('success', `${nameUsers(changed)} ${done}`, takeBack && { ...UNDO_TOAST, action: takeBack });
    }
    return result;
  };

  return { run, isRunning: isPending };
}
