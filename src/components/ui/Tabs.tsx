'use client';

/**
 * Tabs.
 *
 * Accessible tab strip for modals and pages.
 * - `role="tablist"` container; each tab `role="tab"` with `aria-selected`,
 *   `aria-controls`, and roving `tabIndex` (active tab is the only one in the
 *   tab order). Panels are `role="tabpanel"` labelled by their tab.
 * - Arrow-Left/Right move focus between tabs (roving focus); Home/End jump to
 *   first/last. Focusing a tab activates it (automatic activation).
 * - Two visual variants: `line` (underline indicator, default) and
 *   `segmented` (pill inside a `bg-tertiary` track). Sizes sm / md.
 * - Controlled via `value`/`onValueChange`, or uncontrolled with
 *   `defaultValue` (falls back to the first tab).
 *
 * Fully token-driven; active state uses the primary accent.
 */

import {
  ReactNode,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface TabItem {
  /** Stable identifier for this tab; matches `value` / `defaultValue`. */
  value: string;
  /** Visible label. */
  label: ReactNode;
  /** Optional leading icon. */
  icon?: ReactNode;
  /** Optional trailing badge or count. */
  badge?: ReactNode;
  /** Whether this tab has validation errors (renders indicator dot). */
  hasError?: boolean;
  /** Disable selection of this tab. */
  disabled?: boolean;
}

export type TabsVariant = 'line' | 'segmented';
export type TabsSize = 'sm' | 'md';

export interface TabsProps {
  /** Tab definitions, in display order. */
  tabs: TabItem[];
  /** Controlled active value. */
  value?: string;
  /** Initial value when uncontrolled (defaults to the first tab). */
  defaultValue?: string;
  /** Called when the active tab changes. */
  onValueChange?: (value: string) => void;
  /** Visual style. */
  variant?: TabsVariant;
  /** Size. */
  size?: TabsSize;
  /** Accessible label for the tablist. */
  'aria-label'?: string;
  /** Optional panel content keyed by tab value; rendered as a tabpanel. */
  children?: ReactNode;
  className?: string;
}

const sizeStyles: Record<TabsSize, { tab: string; track: string }> = {
  // Tabs retain the compact data-dense desktop rhythm. On phones they keep a
  // 44px touch target while tightening only horizontal padding so a complete
  // tab set (including Settings) does not create a nested page scrollbar.
  sm: { tab: 'text-xs px-3 h-[var(--control-h-sm)] max-sm:min-h-11 max-sm:px-2 gap-1.5', track: 'gap-1' },
  md: { tab: 'text-sm px-4 h-[var(--control-h)] max-sm:min-h-11 max-sm:px-2 max-sm:text-xs gap-2', track: 'gap-1' },
};

export default function Tabs({
  tabs,
  value,
  defaultValue,
  onValueChange,
  variant = 'line',
  size = 'md',
  'aria-label': ariaLabel,
  children,
  className,
}: TabsProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const firstEnabled = useMemo(
    () => tabs.find((t) => !t.disabled)?.value ?? tabs[0]?.value,
    [tabs]
  );

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string | undefined>(
    defaultValue ?? firstEnabled
  );
  const activeValue = isControlled ? value : internalValue;

  const selectValue = useCallback(
    (next: string) => {
      if (!isControlled) setInternalValue(next);
      onValueChange?.(next);
    },
    [isControlled, onValueChange]
  );

  const focusTab = useCallback((index: number) => {
    tabRefs.current[index]?.focus();
  }, []);

  // Roving focus + automatic activation. Skips disabled tabs.
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, index: number) => {
      const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const last = tabs.length - 1;

      const moveTo = (start: number, step: number) => {
        let i = start;
        for (let n = 0; n < tabs.length; n++) {
          i = (i + step + tabs.length) % tabs.length;
          if (!tabs[i]?.disabled) break;
        }
        focusTab(i);
        const t = tabs[i];
        if (t && !t.disabled) selectValue(t.value);
      };

      if (dir !== 0) {
        e.preventDefault();
        moveTo(index, dir);
      } else if (e.key === 'Home') {
        e.preventDefault();
        moveTo(-1, 1);
      } else if (e.key === 'End') {
        e.preventDefault();
        moveTo(last + 1, -1);
      }
    },
    [tabs, focusTab, selectValue]
  );

  const tabId = (v: string) => `tab-${reactId}-${v}`;
  const panelId = (v: string) => `tabpanel-${reactId}-${v}`;

  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        className={twMerge(
          clsx(
            // More tabs than fit scroll sideways; they never shrink into each other.
            'flex items-stretch overflow-x-auto [scrollbar-width:none]',
            variant === 'line' &&
              'border-b border-[var(--color-border-primary)] gap-1',
            variant === 'segmented' &&
              clsx(
                'rounded-[var(--radius-lg)] bg-[var(--color-bg-tertiary)] p-1',
                sizeStyles[size].track
              )
          )
        )}
      >
        {tabs.map((tab, index) => {
          const selected = tab.value === activeValue;
          return (
            <button
              key={tab.value}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={tabId(tab.value)}
              aria-selected={selected}
              aria-controls={panelId(tab.value)}
              aria-disabled={tab.disabled || undefined}
              tabIndex={selected ? 0 : -1}
              disabled={tab.disabled}
              onClick={() => !tab.disabled && selectValue(tab.value)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={twMerge(
                clsx(
                  'inline-flex flex-none items-center justify-center font-medium whitespace-nowrap',
                  'transition-colors duration-[var(--duration-fast)]',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-border-focus)]',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                  sizeStyles[size].tab,
                  variant === 'line' &&
                    clsx(
                      'border-b-2 rounded-none',
                      selected
                        ? 'border-[var(--color-text-link)] text-[var(--color-text-primary)]'
                        : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-nav-hover)]'
                    ),
                  variant === 'segmented' &&
                    clsx(
                      'rounded-[var(--radius-md)]',
                      selected
                        ? 'bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] shadow-sm'
                        : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                    )
                )
              )}
            >
              {tab.icon && (
                <span className="inline-flex flex-shrink-0" aria-hidden="true">
                  {tab.icon}
                </span>
              )}
              <span>{tab.label}</span>
              {tab.badge && (
                <span className="ms-1.5 inline-flex items-center">{tab.badge}</span>
              )}
              {tab.hasError && (
                <span
                  className="ms-1.5 h-1.5 w-1.5 rounded-full bg-[var(--color-tint-error-text)] flex-shrink-0"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>

      {children !== undefined && activeValue !== undefined && (
        <div
          role="tabpanel"
          id={panelId(activeValue)}
          aria-labelledby={tabId(activeValue)}
          tabIndex={0}
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] rounded-[var(--radius-md)]"
        >
          {children}
        </div>
      )}
    </div>
  );
}
