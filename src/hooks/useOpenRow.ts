'use client';

import { useState } from 'react';
import { matchesId } from '@/lib/types/dto';
import { useOpenObject } from './useOpenObject';
import { requestLeave } from './useUnsavedGuard';

/**
 * The open object of a list page and its row. Users and computers are named by
 * their logon name in the address, because that outlives a move.
 */
export function useOpenRow<Row extends { dn: string; samAccountName: string }>(rows: Row[]) {
  const { id, open, close } = useOpenObject();
  const [goneId, setGoneId] = useState<string | null>(null);
  if (goneId !== null && id !== goneId) setGoneId(null);
  const openId = id === goneId ? null : id;
  const index = rows.findIndex((row) => matchesId(row, openId));

  const openRow = (row: Row | undefined) => row && requestLeave(() => open(row.samAccountName));
  return {
    openId,
    row: rows[index] as Row | undefined,
    openRow,
    close,
    /** undefined at the ends of the list, and when the open object is not in it. */
    onPrevious: index > 0 ? () => openRow(rows[index - 1]) : undefined,
    onNext: index >= 0 && index < rows.length - 1 ? () => openRow(rows[index + 1]) : undefined,
    /** Call it after a delete. The address changes a moment later, and nobody should read an object that is gone. */
    forget: (row: Row) => {
      if (!matchesId(row, id)) return;
      setGoneId(id);
      close();
    },
    /** Call it after a move, with the row as it was: a DN in the address does not exist any more. */
    follow: (row: Row) => {
      if (id?.includes('=') && matchesId(row, id)) open(row.samAccountName);
    },
  };
}
