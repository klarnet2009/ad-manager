'use client';

import { useCallback, useMemo, useState } from 'react';

const NONE: ReadonlySet<string> = new Set();

/**
 * The rows of a selection that an action may work on: those in the list, and
 * after "Select all" also those that the list has not loaded yet. A row that was
 * in the list and is not any more is left out. It may not match the filter now,
 * and an action must never include a row that is out of sight.
 *
 * @param fetched Rows that "Select all" has read without the list.
 */
export function useSelectedRows<Row extends { id: string }>(
  { ids }: Pick<Selection, 'ids'>,
  { rows, hasMore }: { rows: Row[]; hasMore: boolean },
  fetched: Row[]
): Row[] {
  const [seen, setSeen] = useState({ rows, fetched, gone: NONE });
  if (seen.rows !== rows || seen.fetched !== fetched) {
    const here = new Set(rows.map((row) => row.id));
    const left = seen.rows.filter((row) => !here.has(row.id)).map((row) => row.id);
    setSeen({ rows, fetched, gone: seen.fetched !== fetched ? NONE : left.length > 0 ? new Set([...seen.gone, ...left]) : seen.gone });
  }
  const { gone } = seen;
  return useMemo(() => {
    if (ids.size === 0) return [];
    const ahead = hasMore ? fetched.filter((row) => !gone.has(row.id)) : [];
    const known = new Map([...ahead, ...rows].map((row) => [row.id, row]));
    return [...ids].flatMap((id) => known.get(id) ?? []);
  }, [ids, hasMore, fetched, gone, rows]);
}

/** The marked rows of a list, by row id. The Table and the selection bar both work on it. */
export interface Selection {
  ids: ReadonlySet<string>;
  count: number;
  has: (id: string) => boolean;
  /** Replaces the selection, for example with the rows that failed. */
  set: (ids: Iterable<string>) => void;
  toggle: (id: string) => void;
  add: (ids: Iterable<string>) => void;
  remove: (ids: Iterable<string>) => void;
  clear: () => void;
}

/**
 * @param resetKey The search, filters and sort as one text. The selection is
 * emptied when it changes: an action must never include a row that is out of sight.
 */
export function useSelection(resetKey: string = ''): Selection {
  const [state, setState] = useState({ resetKey, ids: NONE });
  if (state.resetKey !== resetKey) setState({ resetKey, ids: NONE });
  const ids = state.resetKey === resetKey ? state.ids : NONE;

  const change = useCallback(
    (next: (ids: ReadonlySet<string>) => Iterable<string>) =>
      setState((current) => ({ ...current, ids: new Set(next(current.ids)) })),
    []
  );

  return useMemo(
    () => ({
      ids,
      count: ids.size,
      has: (id) => ids.has(id),
      set: (next) => change(() => next),
      toggle: (id) => change((now) => (now.has(id) ? [...now].filter((other) => other !== id) : [...now, id])),
      add: (more) => change((now) => [...now, ...more]),
      remove: (gone) => {
        const drop = new Set(gone);
        change((now) => [...now].filter((id) => !drop.has(id)));
      },
      clear: () => change(() => []),
    }),
    [ids, change]
  );
}
