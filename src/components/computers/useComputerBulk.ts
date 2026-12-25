'use client';

import { useBulkRun } from '@/hooks/useBulkRun';
import { useBulkComputers, type BulkComputerAction } from '@/lib/query';
import type { ComputerRow } from '@/lib/types/dto';

export const countComputers = (count: number) => `${count.toLocaleString('en')} ${count === 1 ? 'computer' : 'computers'}`;

/** One action on several computers, with its message. `onGone` hears of computers that do not exist any more. */
export function useComputerBulk(onGone?: (dns: string[]) => void) {
  const { mutateAsync, isPending } = useBulkComputers();
  return { run: useBulkRun<ComputerRow, BulkComputerAction>(mutateAsync, countComputers, onGone), isRunning: isPending };
}
