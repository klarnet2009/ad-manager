'use client';

import { useCallback, useMemo, useState } from 'react';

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

const NONE: ReadonlySet<string> = new Set();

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
