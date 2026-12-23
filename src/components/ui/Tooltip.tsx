'use client';

/**
 * Tooltip.
 *
 * Wraps a single trigger element and shows a small bubble on hover AND focus
 * (so it is keyboard reachable). ~400ms open delay; hides immediately on
 * blur / mouse-leave / Escape. The bubble is `role="tooltip"` and is wired to
 * the trigger via `aria-describedby`.
 *
 * Positioning is a simple absolute bubble placed on one of four sides via the
 * `side` prop (top default). Token-styled: `--shadow-md`, `--radius-md`,
 * bg-primary / border-primary / text-primary. Entry animation is gated behind
 * `prefers-reduced-motion`.
 *
 * Use for truncated text and icon-only buttons.
 */

import {
  ReactNode,
  isValidElement,
  useCallback,
  useId,
  useRef,
  useState,
} from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipProps {
  /** Tooltip text/content. */
  content: ReactNode;
  /** The element that triggers the tooltip (must accept a ref + handlers). */
  children: ReactNode;
  /** Which side of the trigger to render on. */
  side?: TooltipSide;
  /** Open delay in ms (hover). */
  delay?: number;
  /** Disable the tooltip entirely (renders the trigger only). */
  disabled?: boolean;
  className?: string;
}

export default function Tooltip({
  content,
  children,
  side = 'top',
  delay = 400,
  disabled = false,
  className,
}: TooltipProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const tooltipId = `tooltip-${reactId}`;
  const [open, setOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const show = useCallback(
    (immediate = false) => {
      clearTimer();
      if (immediate) {
        setOpen(true);
        return;
      }
      timerRef.current = setTimeout(() => setOpen(true), delay);
    },
    [clearTimer, delay]
  );

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  if (disabled || content == null || content === '') {
    return <>{children}</>;
  }

  // A wrapper avoids mutating the trigger (and works for components that do
  // not forward refs). Focus and pointer events bubble from the child.
  const triggerHandlers = {
    onMouseEnter: () => show(),
    onMouseLeave: () => hide(),
    onFocus: () => show(true),
    onBlur: () => hide(),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    },
    'aria-describedby': open ? tooltipId : undefined,
  };

  const anchorName = `--tooltip-anchor-${reactId}`;

  const getAnchorPositionStyle = (s: TooltipSide): React.CSSProperties => {
    switch (s) {
      case 'top':
        return {
          bottom: 'anchor(top)',
          left: 'anchor(center)',
          transform: 'translateX(-50%)',
          marginBottom: '0.375rem',
        };
      case 'bottom':
        return {
          top: 'anchor(bottom)',
          left: 'anchor(center)',
          transform: 'translateX(-50%)',
          marginTop: '0.375rem',
        };
      case 'left':
        return {
          right: 'anchor(left)',
          top: 'anchor(center)',
          transform: 'translateY(-50%)',
          marginRight: '0.375rem',
        };
      case 'right':
        return {
          left: 'anchor(right)',
          top: 'anchor(center)',
          transform: 'translateY(-50%)',
          marginLeft: '0.375rem',
        };
    }
  };

  const trigger = (
    <span
      tabIndex={isValidElement(children) ? undefined : 0}
      style={{ anchorName } as React.CSSProperties}
      {...triggerHandlers}
    >
      {children}
    </span>
  );

  return (
    <span className="relative inline-flex">
      {trigger}
      {open && (
        <span
          role="tooltip"
          id={tooltipId}
          style={
            {
              positionAnchor: anchorName,
              positionTryFallbacks: 'flip-block, flip-inline',
              ...getAnchorPositionStyle(side),
            } as React.CSSProperties
          }
          className={twMerge(
            clsx(
              'pointer-events-none fixed z-[var(--z-popover)] w-max max-w-xs',
              'rounded-[var(--radius-md)] border border-[var(--color-border-primary)]',
              'bg-[var(--color-bg-primary)] px-2.5 py-1.5 text-xs font-medium leading-snug',
              // `tooltip-surface` fades in via @starting-style (globals.css):
              // a transition, so rapid hover in/out interrupts cleanly.
              'text-[var(--color-text-primary)] shadow-md tooltip-surface',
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
