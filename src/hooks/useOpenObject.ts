'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { wasOpenedHere, writeUrl } from './urlState';

export interface OpenObject {
  /** DN or logon name from the address, or null. Compare it to rows with `matchesId`. */
  id: string | null;
  /** Opens an object. When one is open already, the new one takes its place, so Back closes in one step. */
  open: (id: string) => void;
  close: () => void;
}

/** Longer than the browser needs to go back. After it, a step that the unsaved-changes guard held back can be tried again. */
const GOING_BACK_MS = 500;

/** The object that the inspector shows, kept in the address as `?id=`. */
export function useOpenObject(param = 'id'): OpenObject {
  const id = useSearchParams().get(param) || null;

  const goingBackSince = useRef(0);
  useEffect(() => {
    goingBackSince.current = 0;
  }, [id]);

  const open = useCallback(
    (next: string) => {
      const isOpen = new URLSearchParams(window.location.search).has(param);
      writeUrl({ [param]: next }, isOpen ? { openedHere: wasOpenedHere() } : { push: true, openedHere: true });
    },
    [param]
  );

  const close = useCallback(() => {
    if (!new URLSearchParams(window.location.search).has(param)) return;
    if (!wasOpenedHere()) {
      writeUrl({ [param]: undefined });
      return;
    }
    // The address changes a moment later, and a second step back would leave the page.
    if (Date.now() - goingBackSince.current < GOING_BACK_MS) return;
    goingBackSince.current = Date.now();
    // Otherwise every closed object would leave a step for Back that shows nothing new.
    window.history.back();
  }, [param]);

  return useMemo(() => ({ id, open, close }), [id, open, close]);
}
