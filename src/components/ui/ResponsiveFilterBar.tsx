'use client';

import { type ReactNode, useSyncExternalStore } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { twMerge } from 'tailwind-merge';

export interface ResponsiveFilterBarProps {
  children: ReactNode;
  label?: string;
  activeCount?: number;
  className?: string;
}

const desktopFilterQuery = '(min-width: 768px)';

function subscribeToDesktopFilters(onStoreChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const mediaQuery = window.matchMedia(desktopFilterQuery);
  mediaQuery.addEventListener('change', onStoreChange);
  return () => mediaQuery.removeEventListener('change', onStoreChange);
}

function getDesktopFiltersSnapshot() {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia(desktopFilterQuery).matches
    : false;
}

/**
 * Compact desktop/laptop toolbar that becomes a native disclosure on mobile.
 * The same controls stay mounted once, preserving IDs and form state.
 */
export default function ResponsiveFilterBar({
  children,
  label = 'Filters',
  activeCount = 0,
  className,
}: ResponsiveFilterBarProps) {
  const isDesktop = useSyncExternalStore(
    subscribeToDesktopFilters,
    getDesktopFiltersSnapshot,
    () => false
  );

  return (
    <details
      className={twMerge(
        // A toolbar, not a card: on desktop the controls sit directly above the data they filter.
        'group min-w-0 @4xl/workspace:flex-1 rounded-[var(--radius-md)] border border-[var(--color-border-control)] bg-[var(--color-bg-primary)] md:rounded-none md:border-0 md:bg-transparent',
        className
      )}
      aria-label={label}
      open={isDesktop || undefined}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium text-[var(--color-text-primary)] marker:content-none md:hidden [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal className="h-4 w-4 text-[var(--color-text-tertiary)]" aria-hidden="true" />
        <span>{label}</span>
        {activeCount > 0 && (
          <span className="rounded-full bg-[var(--color-tint-primary-bg)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--color-tint-primary-text)]">
            {activeCount} active
          </span>
        )}
        <ChevronDown
          className="ms-auto h-4 w-4 text-[var(--color-text-tertiary)] transition-transform group-open:rotate-180 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </summary>
      <div className="hidden flex-col gap-3 border-t border-[var(--color-border-primary)] p-3 group-open:flex @md/workspace:flex-row @md/workspace:flex-wrap @md/workspace:items-center md:border-t-0 md:p-0">
        {children}
      </div>
    </details>
  );
}
