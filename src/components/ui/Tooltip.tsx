'use client';

import { ReactNode, isValidElement, useCallback, useEffect, useId, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipProps {
  /** Tooltip text. With an empty value only the trigger is rendered. */
  content: ReactNode;
  /** One element, or plain text (which then takes the focus itself). */
  children: ReactNode;
  side?: TooltipSide;
  /** Time until the first tooltip opens on hover, in milliseconds. */
  delay?: number;
  disabled?: boolean;
  /** Also on a click or tap, for a control that is off: a finger has no hover, and the reason must be found. */
  openOnClick?: boolean;
  className?: string;
}

/** While one tooltip was open a moment ago, the next opens without delay and without a fade. */
const GROUP_WINDOW_MS = 400;
let lastClosedAt = 0;

const POSITION: Record<TooltipSide, React.CSSProperties> = {
  top: { positionArea: 'top', marginBlockEnd: 6 } as React.CSSProperties,
  bottom: { positionArea: 'bottom', marginBlockStart: 6 } as React.CSSProperties,
  left: { positionArea: 'left', marginInlineEnd: 6 } as React.CSSProperties,
  right: { positionArea: 'right', marginInlineStart: 6 } as React.CSSProperties,
};
const ORIGIN: Record<TooltipSide, string> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/**
 * Text for an icon button, a cut-off value or a control that is disabled for a
 * reason. Opens on hover and on keyboard focus, closes on Escape and on press.
 *
 * The wrapper has no box of its own, so the trigger keeps its place in a flex
 * row or grid. Anchor and description are written to the trigger itself.
 */
export default function Tooltip({ content, children, side = 'top', delay = 400, disabled = false, openOnClick = false, className }: TooltipProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = `tooltip-${uid}`;
  const anchor = `--${id}`;
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The bubble is not rendered before it is needed: a table has hundreds of triggers.
  const [open, setOpen] = useState<false | 'fade' | 'instant'>(false);
  const [mounted, setMounted] = useState(false);
  const off = disabled || content == null || content === '';

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const hide = useCallback(() => {
    cancel();
    setOpen((was) => {
      if (was) lastClosedAt = Date.now();
      return false;
    });
  }, [cancel]);

  const show = useCallback(
    (atOnce: boolean) => {
      cancel();
      // A trigger whose menu is open needs no explanation on top of it.
      if (wrapperRef.current?.firstElementChild?.getAttribute('aria-expanded') === 'true') return;
      const follows = Date.now() - lastClosedAt < GROUP_WINDOW_MS;
      const start = () => {
        setMounted(true);
        setOpen(follows || atOnce ? 'instant' : 'fade');
      };
      if (follows || atOnce) start();
      else timer.current = setTimeout(start, delay);
    },
    [cancel, delay]
  );

  useEffect(() => cancel, [cancel]);

  useEffect(() => {
    const trigger = wrapperRef.current?.firstElementChild as HTMLElement | null | undefined;
    const bubble = bubbleRef.current;
    if (!open || off || !trigger || !bubble) return;
    const names = trigger.style.getPropertyValue('anchor-name');
    if (!names.includes(anchor)) trigger.style.setProperty('anchor-name', names ? `${names}, ${anchor}` : anchor);
    // A name that says the same is not read twice.
    const describes = trigger.getAttribute('aria-label') !== bubble.textContent;
    const previousDescription = trigger.getAttribute('aria-describedby');
    if (describes) trigger.setAttribute('aria-describedby', [previousDescription, id].filter(Boolean).join(' '));
    bubble.showPopover?.();
    return () => {
      bubble.hidePopover?.();
      if (!describes) return;
      if (previousDescription) trigger.setAttribute('aria-describedby', previousDescription);
      else trigger.removeAttribute('aria-describedby');
    };
  }, [open, off, anchor, id]);

  // A finger gives no "leave" and often no "blur" either.
  useEffect(() => {
    if (!open || !openOnClick) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) hide();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, openOnClick, hide]);

  if (off) return <>{children}</>;

  return (
    <span
      ref={wrapperRef}
      className="contents"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch') show(false);
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      // On the way down, because a button that is off lets no click out.
      onClickCapture={openOnClick ? () => show(true) : undefined}
      onFocus={(e) => {
        if (e.target.matches(':focus-visible')) show(true);
      }}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hide();
      }}
    >
      {isValidElement(children) ? children : <span tabIndex={0}>{children}</span>}
      {mounted && (
        <span
          ref={bubbleRef}
          id={id}
          role="tooltip"
          popover="manual"
          data-instant={open === 'instant' || undefined}
          style={{
            ...POSITION[side],
            positionAnchor: anchor,
            positionTryFallbacks: 'flip-block, flip-inline',
            transformOrigin: ORIGIN[side],
          } as React.CSSProperties}
          className={twMerge(
            clsx(
              'tooltip-surface fixed inset-auto m-0 w-max max-w-72 border-0',
              'rounded-[var(--radius-sm)] bg-[var(--color-bg-raised)] px-2 py-1 text-start text-xs font-medium text-pretty whitespace-normal',
              'text-[var(--color-text-primary)] shadow-[var(--shadow-menu)]',
              className
            )
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}
