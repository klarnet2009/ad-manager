'use client';

import { useEffect, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { MoreHorizontal, X } from 'lucide-react';
import { returnFocusToList } from '@/lib/utils/return-focus';
import Button, { IconButton, type ButtonProps } from './Button';
import DropdownMenu from './DropdownMenu';
import Spinner from './Spinner';
import Tooltip from './Tooltip';
import css from './list.module.css';

export interface ListToolbarProps {
  /** A `SearchField`. */
  search: ReactNode;
  /** `FilterButton`s. */
  children?: ReactNode;
  /** Icon buttons at the end: Columns, Export. */
  actions?: ReactNode;
  /** A `SelectionBar` while rows are selected. It takes the place of the filters, so no row moves. */
  selection?: ReactNode;
}

/**
 * The one row between the page head and a table. It stays at the top while the
 * rows scroll, and the header of the table stays under it: put both into the
 * same parent, the toolbar first.
 */
export function ListToolbar({ search, children, actions, selection }: ListToolbarProps) {
  return (
    <div className={css.toolbar} data-selecting={!!selection || undefined}>
      <div className={clsx(css.search, 'min-w-32 md:w-[260px] md:shrink')}>{search}</div>
      {selection || (
        <>
          {/* More filters than fit scroll sideways, and the edge fades to say so. */}
          <div className={clsx(css.filters, 'scroll-edge-fade')}>{children}</div>
          {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
        </>
      )}
    </div>
  );
}

export interface SelectionBarProps {
  count: number;
  onClear: () => void;
  /** Rows that match the search and filters. Offers "Select all 72" while more than `count` match. */
  total?: number;
  /** Loads what is missing and selects everything that matches. */
  onSelectAll?: () => void;
  isSelectingAll?: boolean;
  /** `SelectionAction`s, with Delete last. */
  children: ReactNode;
  /** `DropdownMenuItem`s for the actions marked `minor`, which leave a narrow bar. */
  menu?: ReactNode;
  /** @deprecated Not shown any more. */
  onInvert?: () => void;
}

export function SelectionBar({ count, onClear, total, onSelectAll, isSelectingAll = false, menu, children }: SelectionBarProps) {
  // The bar goes with the selection, often from under the button that was pressed.
  useEffect(() => returnFocusToList, []);
  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="flex h-[var(--toolbar-h)] min-w-0 flex-1 items-center gap-0.5 rounded-[var(--radius-md)] bg-[var(--color-accent-tint)] px-0.5 text-sm max-md:order-1 max-md:basis-full max-md:overflow-x-auto max-md:[scrollbar-width:none] pointer-coarse:h-11"
    >
      <Tooltip content="Clear selection">
        <IconButton variant="ghost" size="sm" icon={<X aria-hidden="true" />} aria-label="Clear" onClick={onClear} />
      </Tooltip>
      <span role="status" className="shrink-0 px-1 font-medium whitespace-nowrap tabular-nums">
        {count.toLocaleString('en')} selected
      </span>
      {onSelectAll && total !== undefined && total > count && (
        <button
          type="button"
          onClick={onSelectAll}
          disabled={isSelectingAll}
          className="flex h-[var(--control-h-sm)] shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 font-medium whitespace-nowrap text-[var(--color-text-link)] tabular-nums hover:text-[var(--color-text-link-hover)] active:bg-[var(--color-press)]"
        >
          {isSelectingAll && <Spinner size="sm" label="" />}
          Select all {total.toLocaleString('en')}
        </button>
      )}
      <div className="ms-auto flex shrink-0 items-center gap-0.5">
        {children}
        {menu && (
          <span className={css.barMenu}>
            <DropdownMenu
              align="end"
              aria-label="More bulk actions"
              trigger={<IconButton variant="ghost" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label="More bulk actions" />}
            >
              {menu}
            </DropdownMenu>
          </span>
        )}
      </div>
    </div>
  );
}

/** One action in the selection bar. `danger` for Delete. A `minor` one goes into the `menu` of the bar when there is little room. */
export function SelectionAction({ danger, minor, className, ...props }: ButtonProps & { danger?: boolean; minor?: boolean }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className={clsx(
        minor && css.minor,
        danger
          ? 'order-last text-[var(--color-tint-error-text)] hover:bg-[var(--color-tint-error-bg)] hover:text-[var(--color-tint-error-text)]'
          : 'text-[var(--color-text-primary)]',
        className
      )}
      {...props}
    />
  );
}
