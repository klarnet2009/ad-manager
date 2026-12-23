'use client';

import { useCallback, useId, useRef, useState, type CSSProperties } from 'react';

/** The surface of a panel that hangs on its trigger. */
export const POPOVER_SURFACE =
  'anchored-popover border-0 rounded-[var(--radius-lg)] bg-[var(--color-bg-raised)] text-sm text-[var(--color-text-primary)] shadow-[var(--shadow-menu)]';

/** Places a panel below the element with this `anchor-name`, or above it when there is no room. */
export const anchoredTo = (anchor: string, align: 'start' | 'end' = 'start'): CSSProperties =>
  ({
    positionAnchor: anchor,
    insetBlockStart: 'anchor(end)',
    insetInlineStart: align === 'end' ? 'auto' : 'anchor(start)',
    insetInlineEnd: align === 'end' ? 'anchor(end)' : 'auto',
    positionTryFallbacks: 'flip-block, flip-inline, flip-block flip-inline',
  }) as CSSProperties;

/** `ref` for the element that takes the focus when the panel opens. React keeps `autoFocus` to itself, and the browser needs the attribute. */
export const focusOnOpen = (element: HTMLElement | null) => element?.setAttribute('autofocus', '');

/**
 * A panel in the top layer that the browser opens, places and closes (outside
 * click, Escape). Spread `trigger` on a button and `panel` on a div; render the
 * content of the panel only while `isOpen`, so that it starts afresh every time.
 */
export function useAnchoredPopover(align: 'start' | 'end' = 'start') {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = `panel-${uid}`;
  const anchor = `--${id}`;
  const panelRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => panelRef.current?.hidePopover?.(), []);

  return {
    isOpen,
    close,
    trigger: {
      popoverTarget: id,
      'aria-expanded': isOpen,
      'aria-controls': id,
      style: { anchorName: anchor } as CSSProperties,
    },
    panel: {
      ref: panelRef,
      id,
      popover: 'auto' as const,
      onBeforeToggle: (e: React.ToggleEvent<HTMLElement>) => {
        // A panel inside this one reports here too. Before it opens, so that the browser finds the field that takes the focus.
        if (e.target === e.currentTarget && e.newState === 'open') setIsOpen(true);
      },
      // After it has closed: without its content the browser would not know that the focus was inside, and would not give it back to the button.
      onToggle: (e: React.ToggleEvent<HTMLElement>) => {
        if (e.target !== e.currentTarget || e.newState !== 'closed') return;
        // For a panel inside another one the browser does not do that at all.
        if (e.currentTarget.contains(document.activeElement)) document.querySelector<HTMLElement>(`[popovertarget="${id}"]`)?.focus();
        setIsOpen(false);
      },
      style: anchoredTo(anchor, align),
    },
  };
}
