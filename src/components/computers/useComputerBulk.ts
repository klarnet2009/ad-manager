'use client';

import { useBulkRun } from '@/hooks/useBulkRun';
import { useBulkComputers, type BulkComputerAction } from '@/lib/query';
import type { ComputerRow } from '@/lib/types/dto';

export const countComputers = (count: number) => `${count.toLocaleString('en')} ${count === 1 ? 'computer' : 'computers'}`;

/** One action on several computers, with its message. */
export function useComputerBulk() {
  const { mutateAsync, isPending } = useBulkComputers();
  return { run: useBulkRun<ComputerRow, BulkComputerAction>(mutateAsync, countComputers), isRunning: isPending };
}
