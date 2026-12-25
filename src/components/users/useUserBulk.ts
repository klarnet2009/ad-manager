'use client';

import { useBulkRun } from '@/hooks/useBulkRun';
import { useBulkUsers, type BulkUserAction } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';

export { UNDO_TOAST } from '@/hooks/useBulkRun';

export const countUsers = (count: number) => `${count.toLocaleString('en')} ${count === 1 ? 'user' : 'users'}`;
/** "Anna Bērziņa", or "3 users". */
export const nameUsers = (users: UserRow[]) => (users.length === 1 ? users[0].name : countUsers(users.length));

/** One action on several accounts, with its message. `onGone` hears of accounts that do not exist any more. */
export function useUserBulk(onGone?: (dns: string[]) => void) {
  const { mutateAsync, isPending } = useBulkUsers();
  return { run: useBulkRun<UserRow, BulkUserAction>(mutateAsync, countUsers, onGone), isRunning: isPending };
}
