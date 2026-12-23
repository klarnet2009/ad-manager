'use client';

/**
 * The menu behind a "⋯" or a button. A native popover: it lies in the top
 * layer, closes on Escape and on a click outside, and hangs on its trigger by
 * CSS anchor positioning. Arrow keys, Home, End and the first letter move
 * between the items; focus returns to the trigger.
 */

import {
  ReactElement,
  ReactNode,
  cloneElement,
  useCallback,
  useId,
  useRef,
  useState,
} from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export type DropdownMenuAlign = 'start' | 'end';

export interface DropdownMenuProps {
  /** The trigger element. Cloned to receive popover + aria wiring. */
  trigger: ReactElement;
  /** Menu content — `DropdownMenuItem` / `DropdownMenuSeparator` children. */
  children: ReactNode;
  /** Horizontal alignment of the panel relative to the trigger. */
  align?: DropdownMenuAlign;
  /** Accessible label for the menu (use when items are icon-only). */
  'aria-label'?: string;
  /** Class applied to the menu panel. */
  className?: string;
}

export interface DropdownMenuItemProps {
  children: ReactNode;
  /** Click handler — the menu closes automatically afterwards. */
  onSelect?: () => void;
  /** `danger` is red and only for deletion. */
  variant?: 'default' | 'danger';
  /** Optional leading icon. */
  icon?: ReactNode;
  disabled?: boolean;
  /** Disables the item and says why under its label. */
  disabledReason?: string;
  className?: string;
}

export interface DropdownMenuSeparatorProps {
  className?: string;
}

/**
 * A single menu item. Rendered as `role="menuitem"`. The parent `DropdownMenu`
 * closes the containing native popover after the selection is made.
 */
export function DropdownMenuItem({
  children,
  onSelect,
  variant = 'default',
  icon,
  disabled = false,
  disabledReason,
  className,
}: DropdownMenuItemProps) {
  const off = disabled || !!disabledReason;
  return (
    <button
      type="button"
      role="menuitem"
      // With a reason it stays focusable, so a screen reader can reach it.
      disabled={disabled && !disabledReason}
      aria-disabled={off || undefined}
      onClick={(event) => {
        if (off) return;
        onSelect?.();
        (event.currentTarget.closest('[role="menu"][popover]') as HTMLElement | null)?.hidePopover?.();
      }}
      className={twMerge(
        clsx(
          'flex min-h-8 w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2 py-1 text-start text-sm font-medium',
          'transition-colors duration-[var(--duration-fast)] focus-visible:outline-offset-[-2px] [&_svg]:size-4',
          off
            ? 'cursor-not-allowed text-[var(--color-text-disabled)]'
            : variant === 'danger'
              ? 'text-[var(--color-tint-error-text)] hover:bg-[var(--color-tint-error-bg)] focus-visible:bg-[var(--color-tint-error-bg)] active:bg-[color-mix(in_oklab,var(--color-tint-error-text)_16%,var(--color-tint-error-bg))]'
              : 'text-[var(--color-text-primary)] hover:bg-[var(--color-nav-hover)] focus-visible:bg-[var(--color-nav-hover)] active:bg-[var(--color-press)] [&_svg]:text-[var(--color-text-secondary)]',
          className
        )
      )}
    >
      {icon && (
        <span className="inline-flex shrink-0" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{children}</span>
        {disabledReason && (
          <span className="block text-xs font-normal text-pretty text-[var(--color-text-tertiary)]">{disabledReason}</span>
        )}
      </span>
    </button>
  );
}

/** Visual divider between menu groups. */
export function DropdownMenuSeparator({ className }: DropdownMenuSeparatorProps) {
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      className={twMerge('mx-2 my-1 h-px bg-[var(--color-border-primary)]', className)}
    />
  );
}

export default function DropdownMenu({
  trigger,
  children,
  align = 'start',
  'aria-label': ariaLabel,
  className,
}: DropdownMenuProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const panelId = `dropdown-${uid}`;
  const anchorName = `--dropdown-anchor-${uid}`;

  const [isOpen, setIsOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    panelRef.current?.hidePopover();
  }, []);

  const handleMenuKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const items = Array.from(
        panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []
      );
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      const focusItem = (index: number) => items[index]?.focus();

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          focusItem((currentIndex + 1 + items.length) % items.length);
          break;
        case 'ArrowUp':
          e.preventDefault();
          focusItem((currentIndex - 1 + items.length) % items.length);
          break;
        case 'Home':
          e.preventDefault();
          focusItem(0);
          break;
        case 'End':
          e.preventDefault();
          focusItem(items.length - 1);
          break;
        case 'Escape':
          e.preventDefault();
          close();
          break;
        default: {
          if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
          const letter = e.key.toLowerCase();
          const next = [...items.slice(currentIndex + 1), ...items.slice(0, currentIndex + 1)];
          next.find((item) => item.textContent?.trim().toLowerCase().startsWith(letter))?.focus();
        }
      }
      // A list or an inspector around the trigger listens for the same keys.
      e.stopPropagation();
    },
    [close]
  );

  // Clone the trigger to wire popover + aria attributes.
  const wiredTrigger = cloneElement(trigger as ReactElement<any>, {
    popoverTarget: panelId,
    'aria-haspopup': 'menu',
    'aria-expanded': isOpen,
    'aria-controls': panelId,
    style: { ...(trigger.props as any)?.style, anchorName } as React.CSSProperties,
  });

  return (
    <div className="relative inline-flex">
      {wiredTrigger}

      <div
        ref={panelRef}
        id={panelId}
        popover="auto"
        role="menu"
        aria-label={ariaLabel}
        onToggle={(e) => {
          const opening = (e as unknown as ToggleEvent).newState === 'open';
          setIsOpen(opening);
          if (opening) {
            queueMicrotask(() => {
              panelRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
            });
          }
        }}
        onKeyDown={handleMenuKeyDown}
        // Both inline insets are always written (one of them `auto`) rather
        // than only the active one: a conditional key would leave the stale
        // side behind if `align` ever flipped, re-creating the
        // over-constrained box that `.anchored-popover` exists to prevent.
        style={
          {
            positionAnchor: anchorName,
            insetBlockStart: 'anchor(end)',
            insetInlineStart: align === 'end' ? 'auto' : 'anchor(start)',
            insetInlineEnd: align === 'end' ? 'anchor(end)' : 'auto',
            positionTryFallbacks: 'flip-block, flip-inline',
          } as React.CSSProperties
        }
        className={twMerge(
          clsx(
            'anchored-popover min-w-44 max-w-72 border-0 p-1',
            'rounded-[var(--radius-lg)] bg-[var(--color-bg-raised)] shadow-[var(--shadow-menu)]',
            className
          )
        )}
      >
        {children}
      </div>
    </div>
  );
}
