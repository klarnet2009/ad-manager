'use client';

/**
 * Sections of one object or page. Arrow keys, Home and End move between the
 * tabs and open them at once; nothing animates. For a choice without sections
 * of its own (a view, a theme) use `SegmentedControl`.
 */
import {
  ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { clsx } from 'clsx';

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
  /** Size. */
  size?: TabsSize;
  /** Accessible label for the tablist. */
  'aria-label'?: string;
  /** Optional panel content keyed by tab value; rendered as a tabpanel. */
  children?: ReactNode;
  className?: string;
}

const SIZES: Record<TabsSize, string> = {
  sm: 'h-8 text-xs',
  md: 'h-9 text-sm',
};

export default function Tabs({
  tabs,
  value,
  defaultValue,
  onValueChange,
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

  // On a phone the open tab may be beyond the edge. Only the strip moves, never the page.
  useEffect(() => {
    const tab = tabRefs.current[tabs.findIndex((t) => t.value === activeValue)];
    const strip = tab?.parentElement;
    if (!tab || !strip) return;
    const start = tab.offsetLeft - strip.offsetLeft;
    if (start < strip.scrollLeft) strip.scrollLeft = start;
    else if (start + tab.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = start + tab.offsetWidth - strip.clientWidth;
    // Not on every new `tabs` array, or it would pull a strip back that somebody scrolls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeValue]);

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
      <div className="border-b border-[var(--color-border-primary)]">
      <div
        role="tablist"
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        // More tabs than fit scroll sideways; they never shrink into each other.
        // The first label starts on the left edge of the content below.
        className="-ms-2.5 -mb-px flex items-stretch overflow-x-auto [scrollbar-width:none]"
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
              aria-controls={children !== undefined ? panelId(tab.value) : undefined}
              aria-disabled={tab.disabled || undefined}
              tabIndex={selected ? 0 : -1}
              disabled={tab.disabled}
              onClick={() => !tab.disabled && selectValue(tab.value)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={clsx(
                'relative inline-flex flex-none items-center justify-center gap-1.5 px-2.5 font-medium whitespace-nowrap [&_svg]:size-4',
                'focus-visible:rounded-[var(--radius-sm)] focus-visible:outline-offset-[-3px]',
                'disabled:cursor-not-allowed disabled:opacity-45',
                SIZES[size],
                selected
                  ? 'text-[var(--color-text-primary)] after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--color-text-primary)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              )}
            >
              {tab.icon && (
                <span className="inline-flex shrink-0" aria-hidden="true">
                  {tab.icon}
                </span>
              )}
              {tab.label}
              {tab.badge != null && tab.badge !== false && (
                <span className="text-xs font-normal tabular-nums text-[var(--color-text-tertiary)]">{tab.badge}</span>
              )}
              {tab.hasError && (
                <span className="size-1.5 shrink-0 rounded-full bg-[var(--color-tint-error-text)]">
                  <span className="sr-only">, has errors</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      </div>

      {children !== undefined && activeValue !== undefined && (
        <div role="tabpanel" id={panelId(activeValue)} aria-labelledby={tabId(activeValue)} tabIndex={0} className="rounded-[var(--radius-sm)]">
          {children}
        </div>
      )}
    </div>
  );
}
