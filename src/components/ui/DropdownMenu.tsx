'use client';

/**
 * DropdownMenu.
 *
 * A menu surface built on the native Popover API (`popover="auto"`) so it
 * renders in the top layer (escapes `overflow:hidden` clipping), gets native
 * light-dismiss + Escape, and never needs a manual outside-click listener.
 * The panel is anchored to its trigger via CSS anchor positioning, matching
 * the existing `OUTreeDropdown` / account-menu pattern.
 *
 * A11y:
 *   - trigger gets `aria-haspopup="menu"`, `aria-expanded`, `aria-controls`
 *   - panel is `role="menu"`; items are `role="menuitem"`
 *   - ArrowUp/ArrowDown roving focus (wrapping, skips disabled + separators),
 *     Home/End jump to first/last, Escape closes and restores focus to trigger
 *
 * Items support a `default` and `danger` variant, an optional leading icon,
 * and `DropdownMenuSeparator` rules between groups.
 *
 * Backs row "⋮" action menus and bulk-action menus.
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
  /** Visual intent. `danger` uses the error tint for destructive actions. */
  variant?: 'default' | 'danger';
  /** Optional leading icon. */
  icon?: ReactNode;
  disabled?: boolean;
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
  className,
}: DropdownMenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      aria-disabled={disabled || undefined}
      onClick={(event) => {
        if (disabled) return;
        onSelect?.();
        (event.currentTarget.closest('[role="menu"][popover]') as HTMLElement | null)?.hidePopover?.();
      }}
      className={twMerge(
        clsx(
          'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm font-medium',
          'rounded-[var(--radius-sm)] transition-[background-color,color,scale] duration-[var(--duration-fast)]',
          'active:scale-[0.96]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]',
          'disabled:cursor-not-allowed disabled:opacity-50',
          variant === 'danger'
            ? 'text-[var(--color-tint-error-text)] hover:bg-[var(--color-tint-error-bg)]'
            : 'text-[var(--color-text-primary)] hover:bg-[var(--color-nav-hover)] active:bg-[var(--color-press)]',
          className
        )
      )}
    >
      {icon && (
        <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="flex-1 truncate">{children}</span>
    </button>
  );
}

/** Visual divider between menu groups. */
export function DropdownMenuSeparator({ className }: DropdownMenuSeparatorProps) {
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      className={twMerge('my-1 h-px bg-[var(--color-border-primary)]', className)}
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
        default:
          break;
      }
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
            'anchored-popover min-w-[10rem] max-w-[18rem] p-1',
            'rounded-[var(--radius-lg)] border border-[var(--color-border-secondary)]',
            'bg-[var(--color-bg-raised)] shadow-[var(--shadow-lg)]',
            className
          )
        )}
      >
        {children}
      </div>
    </div>
  );
}
