'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import { LEAVE_EVENT, SESSION_ENDED_EVENT, mayLeave, type LeaveDetail } from '@/components/layout/leave';

export interface UnsavedGuard {
  /** Show "Discard changes?" where the save buttons are. `Inspector` and `FormDialog` do this themselves. */
  asking: boolean;
  /** Runs `action` at once, or keeps it until the person decides. Returns true when it ran. */
  leave: (action: () => void) => boolean;
  /** Stay and go on editing. */
  keep: () => void;
  /** Give the changes up and run what was kept. */
  discard: () => void;
  /** The session is over, and the page stayed for the changes. True until the next save. */
  sessionEnded: boolean;
}

export interface UnsavedGuardOptions {
  dirty: boolean;
  /** Nothing may leave: a save is running, or a password is on screen that is shown only once. */
  busy?: boolean;
  /** Puts the form back, so that `dirty` becomes false. Runs before the kept action. */
  onDiscard: () => void;
}

type Leave = UnsavedGuard['leave'];

/** Guards with something to protect. The last one lies on top, and only it answers. */
const active: Leave[] = [];

/**
 * For a page: runs `action` at once, or after the open editor has let go. Every
 * change of the open object goes through it: `requestLeave(() => open(row.id))`.
 */
export function requestLeave(action: () => void): void {
  if (mayLeave(action)) action();
}

/** The part of the Navigation API that is used here. TypeScript does not know it yet. */
interface TraverseEvent extends Event {
  navigationType: string;
  destination: { key: string; sameDocument: boolean };
}
interface Navigation extends EventTarget {
  traverseTo: (key: string) => unknown;
}

/**
 * One rule for unsaved changes: whatever leaves the editor asks first, in the
 * editor itself. Links, Back, closing the tab and everything that asks with
 * `mayLeave` are caught here; the buttons of the editor call `leave`.
 */
export function useUnsavedGuard({ dirty, busy = false, onDiscard }: UnsavedGuardOptions): UnsavedGuard {
  const [asked, setAsked] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [wasBusy, setWasBusy] = useState(busy);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    if (busy) setSessionEnded(false);
  }
  const kept = useRef<(() => void) | null>(null);
  const latest = useRef({ dirty, busy, onDiscard });
  useEffect(() => {
    latest.current = { dirty, busy, onDiscard };
  });

  const leave = useCallback<Leave>((action) => {
    if (latest.current.busy) return false;
    if (latest.current.dirty) {
      kept.current = action;
      setAsked(true);
      return false;
    }
    action();
    return true;
  }, []);

  const keep = useCallback(() => {
    kept.current = null;
    setAsked(false);
  }, []);

  const discard = useCallback(() => {
    const action = kept.current;
    kept.current = null;
    setAsked(false);
    setSessionEnded(false);
    // The action may ask again on its way, for example a link that is clicked once more.
    latest.current = { ...latest.current, dirty: false };
    latest.current.onDiscard();
    action?.();
  }, []);

  // Saved while the question was open: nothing is lost any more, so go on.
  useEffect(() => {
    if (!asked || dirty || busy) return;
    const action = kept.current;
    kept.current = null;
    setAsked(false);
    action?.();
  }, [asked, dirty, busy]);

  const guarding = dirty || busy;
  useEffect(() => {
    if (!guarding) return;
    active.push(leave);
    /** False for a moment after Discard, and for an editor under another one. */
    const protects = () => (latest.current.dirty || latest.current.busy) && active.at(-1) === leave;

    const onLeave = (event: Event) => {
      if (!protects()) return;
      event.preventDefault();
      leave((event as CustomEvent<LeaveDetail>).detail.proceed);
    };

    const onSessionEnded = (event: Event) => {
      if (!protects()) return;
      event.preventDefault();
      setSessionEnded(true);
    };

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link?.href || link.target === '_blank' || link.hasAttribute('download')) return;
      const to = new URL(link.href, location.href);
      if (to.origin === location.origin && to.pathname === location.pathname && to.search === location.search) return;
      if (!protects()) return;
      event.preventDefault();
      event.stopPropagation();
      leave(() => link.click());
    };

    const navigation = (window as { navigation?: Navigation }).navigation;
    let allowed: string | null = null;
    const onNavigate = (event: Event) => {
      const { navigationType, destination } = event as TraverseEvent;
      if (navigationType !== 'traverse' || !event.cancelable || destination.key === allowed) return;
      if (!protects()) return;
      event.preventDefault();
      leave(() => {
        allowed = destination.key;
        navigation?.traverseTo(destination.key);
      });
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (protects()) event.preventDefault();
    };

    window.addEventListener(LEAVE_EVENT, onLeave);
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    document.addEventListener('click', onClick, true);
    navigation?.addEventListener('navigate', onNavigate);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      active.splice(active.indexOf(leave), 1);
      window.removeEventListener(LEAVE_EVENT, onLeave);
      window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
      document.removeEventListener('click', onClick, true);
      navigation?.removeEventListener('navigate', onNavigate);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [guarding, leave]);

  const asking = asked && dirty;
  return useMemo(() => ({ asking, leave, keep, discard, sessionEnded }), [asking, leave, keep, discard, sessionEnded]);
}

/**
 * Where the focus goes with the question: to "Keep editing" when it appears, and
 * after that button back to the field that was used last. It returns there too
 * after a save, during which the fields are inert. A line that went with the save
 * passes it on to the field of its section, or else to the title.
 */
export function useQuestionFocus(guard: UnsavedGuard, isSaving: boolean) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLElement | null>(null);
  /** Where the field was, while it is still in the page. */
  const place = useRef<{ section: Element | null; frame: Element | null }>({ section: null, frame: null });
  useEffect(() => {
    if (!guard.asking) return;
    keepRef.current?.focus();
    // The search that led here closes now too, and a dialog that closes takes the focus back to the field.
    const frame = requestAnimationFrame(() => keepRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [guard.asking]);
  useEffect(() => {
    if (!isSaving) return;
    return () => {
      const focused = document.activeElement;
      if (focused && focused !== document.body && !(focused instanceof HTMLDialogElement)) return;
      const { section, frame } = place.current;
      const next = field.current?.isConnected ? field.current : (section?.querySelector<HTMLElement>('input') ?? frame?.querySelector<HTMLElement>('h2'));
      next?.focus();
    };
  }, [isSaving]);
  return {
    keepRef,
    keep: () => {
      guard.keep();
      field.current?.focus();
    },
    /** On the element around the fields. */
    onFocus: (e: FocusEvent<HTMLElement>) => {
      field.current = e.target;
      place.current = { section: e.target.closest('[data-section]'), frame: e.target.closest('[data-inspector], dialog') };
    },
  };
}
