'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { returnFocusToList } from '@/lib/utils/return-focus';

/** Longer than the slowest exit of a dialog. */
const EXIT_MS = 200;

/**
 * State of a dialog about one object. It exists only from opening until its exit
 * is over, so it always starts afresh and leaves nothing behind, such as a password.
 *
 *   const reset = useDialog<UserRow>();
 *   <Button onClick={() => reset.open(user)} />
 *   {reset.item && <ResetPasswordDialog key={reset.key} isOpen={reset.isOpen} onClose={reset.close} user={reset.item} />}
 */
export function useDialog<Item>() {
  const [state, setState] = useState<{ item: Item | null; isOpen: boolean; key: number }>({ item: null, isOpen: false, key: 0 });

  const open = useCallback((item: Item) => setState((now) => ({ item, isOpen: true, key: now.key + 1 })), []);
  const close = useCallback(() => setState((now) => ({ ...now, isOpen: false })), []);

  const isLeaving = !state.isOpen && state.item !== null;
  useEffect(() => {
    if (!isLeaving) return;
    // The button of a row that opened it may be hidden by now, and then the browser drops the focus.
    returnFocusToList();
    const timer = setTimeout(() => setState((now) => (now.isOpen ? now : { ...now, item: null })), EXIT_MS);
    return () => clearTimeout(timer);
  }, [isLeaving]);

  return useMemo(() => ({ ...state, open, close }), [state, open, close]);
}
