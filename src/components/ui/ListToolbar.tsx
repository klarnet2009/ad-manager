'use client';

import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import Button, { IconButton, type ButtonProps } from './Button';

/**
 * Search and filters above a list. A selection takes the place of the filters,
 * so no row moves under the pointer, and stays under the header while scrolling.
 */
export function ListToolbar({
  search,
  selection,
  children,
}: {
  search: ReactNode;
  selection?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={twMerge(
        'mb-3 mt-6 flex flex-col gap-3 @4xl/workspace:flex-row @4xl/workspace:items-center',
        // The offsets undo the top padding of the workspace and, while the search
        // has a row of its own, that row: only the selection stays in view.
        // The page colour behind it hides the rows that pass underneath.
        selection && "sticky -top-[4.5rem] z-20 before:absolute before:-inset-x-4 before:-inset-y-2 before:-z-10 before:bg-[var(--color-bg-secondary)] before:content-[''] md:-top-16 md:pointer-coarse:-top-[4.5rem] @4xl/workspace:-top-4 xl:-top-6"
      )}
    >
      <div className="min-w-0 @4xl/workspace:w-72 @4xl/workspace:flex-none">{search}</div>
      {selection || children}
    </div>
  );
}

export function SelectionBar({
  count,
  onClear,
  onInvert,
  children,
}: {
  count: number;
  onClear: () => void;
  onInvert?: () => void;
  /** The actions, right aligned. */
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="material-panel flex min-h-12 min-w-0 flex-1 items-center gap-1 rounded-[var(--radius-lg)] px-1 shadow-[var(--shadow-md)] ring-1 ring-[var(--color-badge-primary-border)] md:-my-0.5 md:min-h-10"
    >
      <IconButton
        variant="ghost"
        size="sm"
        icon={<X className="h-4 w-4" />}
        aria-label="Clear"
        title="Clear selection"
        onClick={onClear}
      />
      <span role="status" className="whitespace-nowrap text-sm font-medium tabular-nums text-[var(--color-text-primary)]">
        {count} selected
      </span>
      {onInvert && (
        <Button variant="ghost" size="sm" onClick={onInvert} className="max-md:hidden">
          Invert selection
        </Button>
      )}
      <div className="ms-auto flex items-center gap-1">{children}</div>
    </div>
  );
}

/** One action in the selection bar. */
export function SelectionAction({ danger, ...props }: ButtonProps & { danger?: boolean }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={
        danger
          ? 'text-[var(--color-tint-error-text)] hover:bg-[var(--color-tint-error-bg)] hover:text-[var(--color-tint-error-text)] max-md:px-2'
          : 'max-md:px-2'
      }
      {...props}
    />
  );
}
