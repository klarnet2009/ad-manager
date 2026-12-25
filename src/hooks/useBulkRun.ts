'use client';

import { useToast } from '@/components/ui/Toast';
import type { BulkResult } from '@/lib/query';
import { rdnOf } from '@/lib/utils/dn-helpers';

export const UNDO_TOAST = { isPersistent: false, duration: 8000 };

/** Thrown by an Undo that took back a part of the change. */
export class PartlyUndone extends Error {}

type Row = { dn: string; name: string };

export interface BulkMessages<R extends Row> {
  /** For the message, after the names: "added to Sales Team". */
  done: string;
  /** Takes the action back for the objects that it changed. */
  undo?: (changed: R[]) => Promise<unknown>;
}

/**
 * The message of an action on several objects, with Undo. It rejects when
 * nothing was changed, so a dialog can stay open and say why. Read `failed` for the rest.
 * `count` names a number of them: "3 users". `onGone` hears of objects that the
 * directory does not have any more: nothing can be done with them, so they must not stay selected.
 */
export function useBulkRun<R extends Row, Action extends object>(
  send: (request: Action & { dns: string[] }) => Promise<BulkResult>,
  count: (n: number) => string,
  onGone?: (dns: string[]) => void
) {
  const { addToast } = useToast();

  return async (rows: R[], action: Action, { done, undo }: BulkMessages<R>): Promise<BulkResult> => {
    const result = await send({ ...action, dns: rows.map((row) => row.dn) });
    const gone = result.failed.filter((item) => item.code === 'not_found').map((item) => item.dn);
    if (gone.length > 0) onGone?.(gone);
    const failed = new Map(result.failed.map((item) => [item.dn.toLowerCase(), item.error]));
    const changed = rows.filter((row) => !failed.has(row.dn.toLowerCase()));
    const reasons = rows
      .filter((row) => failed.has(row.dn.toLowerCase()))
      .map((row) => `${row.name}: ${failed.get(row.dn.toLowerCase())}`);
    const shown = reasons.slice(0, 3).join('. ') + (reasons.length > 3 ? `. And ${reasons.length - 3} more.` : '');

    if (changed.length === 0) throw new Error(rows.length === 1 ? result.failed[0]?.error : `No account was changed. ${shown}`);
    // After a move the objects have new names, and the next change of one of them makes this Undo outdated.
    const { targetOU } = action as { targetOU?: string };
    const about = changed.map((row) => (targetOU ? `${rdnOf(row.dn)},${targetOU}` : row.dn));
    const takeBack = undo && {
      label: 'Undo',
      onClick: () => void undo(changed).catch((error: Error) => addToast('error', error.message, { title: error instanceof PartlyUndone ? 'Not everything was undone' : 'Undo did not work' })),
    };
    if (reasons.length > 0) {
      addToast('warning', shown, { title: `${changed.length} of ${count(rows.length)} ${done}`, isPersistent: true, action: takeBack, about });
    } else {
      const names = changed.length === 1 ? changed[0].name : count(changed.length);
      addToast('success', `${names} ${done}`, takeBack && { ...UNDO_TOAST, action: takeBack, about });
    }
    return result;
  };
}
