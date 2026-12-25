'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { ChevronDown, MoreHorizontal, X } from 'lucide-react';
import { returnFocusToList } from '@/lib/utils/return-focus';
import Button, { IconButton, type ButtonProps } from './Button';
import DropdownMenu from './DropdownMenu';
import Spinner from './Spinner';
import Tooltip from './Tooltip';
import { POPOVER_SURFACE, useAnchoredPopover } from './useAnchoredPopover';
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
          <Filters>{children}</Filters>
          {actions && <div className="ms-auto flex shrink-0 items-center gap-1">{actions}</div>}
        </>
      )}
    </div>
  );
}

/** On a phone the filters have a row of their own that scrolls under the thumb. */
const FOLDS = '(min-width: 768px)';
/** Room for the button "More", with its gap. */
const MORE_WIDTH = 76;
const GAP = 4;

/** The filters, and "More" for those without room. A filter that is set always stays in the row: nobody should read a short list without seeing why. */
function Filters({ children }: { children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { isOpen, close, trigger, panel } = useAnchoredPopover();
  /** Numbers of the filters behind "More", as one text, so that an equal result draws nothing again. */
  const [folded, setFolded] = useState('');

  // Every filter is in both places, and an attribute that React does not know hides it in one of them.
  const fold = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const filters = [...row.children] as HTMLElement[];
    const more = row.nextElementSibling?.matches('[data-more]') ? (row.nextElementSibling as HTMLElement) : null;
    more?.style.setProperty('display', 'none');
    row.removeAttribute('data-folding');
    row.parentElement?.removeAttribute('data-tight');
    filters.forEach((filter) => filter.removeAttribute('data-folded'));

    const out: number[] = [];
    const isTooNarrow = () => window.matchMedia?.(FOLDS).matches && row.scrollWidth > row.clientWidth;
    if (isTooNarrow()) row.parentElement?.setAttribute('data-tight', '');
    if (isTooNarrow()) {
      const isSet = (filter: HTMLElement) => filter.dataset.set !== undefined;
      const width = (filter: HTMLElement) => filter.offsetWidth + GAP;
      let room = row.clientWidth - 2 * GAP - MORE_WIDTH - filters.filter(isSet).reduce((sum, filter) => sum + width(filter), 0);
      filters.forEach((filter, index) => {
        if (isSet(filter)) return;
        room -= width(filter);
        if (room < 0 || out.length > 0) out.push(index);
      });
    }

    const { activeElement } = document;
    out.forEach((index) => filters[index].setAttribute('data-folded', ''));
    row.toggleAttribute('data-folding', out.length > 0);
    more?.style.removeProperty('display');
    setFolded(out.join());

    // The focus goes with a filter that changes its place.
    const chosen = [...(listRef.current?.children ?? [])].findIndex((filter) => filter.contains(activeElement));
    if (chosen >= 0 && !out.includes(chosen)) {
      close();
      filters[chosen]?.querySelector('button')?.focus();
    } else if (out.some((index) => filters[index].contains(activeElement))) {
      setTimeout(() => row.nextElementSibling?.querySelector('button')?.focus());
    }
  }, [close]);

  useLayoutEffect(fold);
  useEffect(() => {
    const toolbar = rowRef.current?.parentElement;
    if (!toolbar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fold);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [fold]);

  useLayoutEffect(() => {
    const isFolded = new Set(folded.split(','));
    const filters = [...(listRef.current?.children ?? [])];
    filters.forEach((filter, index) => filter.toggleAttribute('data-folded', !isFolded.has(String(index))));
    // The browser gives it the focus when the panel opens.
    filters.find((filter) => !filter.hasAttribute('data-folded'))?.querySelector('button')?.setAttribute('autofocus', '');
  });

  return (
    <>
      <div ref={rowRef} className={clsx(css.filters, 'scroll-edge-fade')}>{children}</div>
      {folded && (
        <div data-more="" className="shrink-0">
          <Button
            variant="ghost"
            {...trigger}
            aria-haspopup="dialog"
            aria-label="More filters"
            rightIcon={<ChevronDown className="size-3.5 text-[var(--color-text-tertiary)]" aria-hidden="true" />}
            className="gap-1 ps-2.5 pe-2"
          >
            More
          </Button>
          <div {...panel} role="dialog" aria-label="More filters" className={clsx(POPOVER_SURFACE, 'min-w-44 p-1')}>
            {isOpen && <div ref={listRef} className={clsx(css.folded, 'flex flex-col')}>{children}</div>}
          </div>
        </div>
      )}
    </>
  );
}

export interface SelectionBarProps {
  count: number;
  onClear: () => void;
  /** Rows that match the search and filters. Offers "Select all 72" while more than `count` match, and "Select all" while the number is not known. */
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
  // Without a total only a finished "Select all" tells that nothing is left to select. After a failure the count is the old one.
  const [run, setRun] = useState({ isOn: isSelectingAll, before: count, all: -1 });
  if (run.isOn !== isSelectingAll) {
    setRun(isSelectingAll ? { isOn: true, before: count, all: -1 } : { isOn: false, before: count, all: count === run.before ? -1 : count });
  }
  const isMoreThere = total === undefined ? count !== run.all : total > count;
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
      {onSelectAll && isMoreThere && (
        <button
          type="button"
          onClick={onSelectAll}
          disabled={isSelectingAll}
          className="flex h-[var(--control-h-sm)] shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] px-1.5 font-medium whitespace-nowrap text-[var(--color-text-link)] tabular-nums hover:text-[var(--color-text-link-hover)] active:bg-[var(--color-press)]"
        >
          {isSelectingAll && <Spinner size="sm" label="" />}
          {total === undefined ? 'Select all' : `Select all ${total.toLocaleString('en')}`}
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
