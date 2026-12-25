'use client';

import { forwardRef, memo, useEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { Selection } from '@/hooks/useSelection';
import Button from './Button';
import Checkbox from './Checkbox';
import EmptyState, { ErrorState } from './EmptyState';
import Skeleton from './Skeleton';
import css from './list.module.css';

/** Where a column goes on a phone, where every row has two lines. */
export type MobilePlace = 'title' | 'subtitle' | 'trailing' | 'actions' | 'hidden';

export interface TableColumn<T = Record<string, unknown>> {
  key: string;
  header: ReactNode;
  /** One line. Without it the value itself is shown, or a dash. */
  render?: (value: any, row: T, index: number) => ReactNode;
  sortable?: boolean;
  /** The first click sorts this way: `desc` for dates and counts. */
  firstDirection?: 'asc' | 'desc';
  /** CSS width. Columns without one share the rest. */
  width?: string;
  align?: 'left' | 'center' | 'right';
  className?: string;
  /** Figures of equal width: counts, dates, times. */
  numeric?: boolean;
  /** Leaves when the table (not the window) is narrower than 640, 768, 960 or 1152px. */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
  /** On the title column: its text starts after a 16px icon. On a phone the second line then starts under the text. */
  leadingIcon?: boolean;
  mobile?: MobilePlace;
  /** @deprecated Use `mobile`. The first two `detail` columns become the second line and the value at the end. */
  mobilePriority?: 'primary' | 'detail' | 'hidden' | 'actions';
  /** @deprecated Rows on a phone have no labels. */
  mobileLabel?: ReactNode;
}

export interface TableProps<T = Record<string, unknown>> extends HTMLAttributes<HTMLTableElement> {
  columns: TableColumn<T>[];
  data: T[];
  keyExtractor: (row: T, index: number) => string;
  /** What the list holds: "Users". */
  label?: string;

  /**
   * Opens the object of a row: click anywhere, or Enter. It also turns on the
   * keyboard model of a list: one stop for Tab, arrows or J and K between the
   * rows, Up from the first row into the header. While `openId` is set, the
   * arrow keys call it too, so the inspector follows.
   */
  onRowClick?: (row: T, index: number) => void;
  /** Key of the row that is open in the inspector. */
  openId?: string | null;
  /** From `useSelection`. Adds the checkboxes, ranges with Shift, and Escape. */
  selection?: Selection;
  /** What to call a row, for its checkbox. By default the value of the title column. */
  rowLabel?: (row: T) => string;
  /** A quiet heading above the first row of each group. The rows must be sorted by it. */
  groupLabel?: (row: T) => string;
  /** More than the plain text of `groupLabel`, which still tells the groups apart. */
  groupHeading?: (row: T) => ReactNode;

  onSort?: (key: string, direction: 'asc' | 'desc') => void;
  sortKey?: string;
  sortDirection?: 'asc' | 'desc';

  isLoading?: boolean;
  /** The rows still answer the former filter: they stay, dimmed. Without rows the table waits as for the first answer. */
  isUpdating?: boolean;
  skeletonRows?: number;
  /** What failed, instead of the table. */
  error?: string | null;
  errorTitle?: string;
  onRetry?: () => void;
  emptyMessage?: string;
  emptyDescription?: string;
  emptyIcon?: ReactNode;
  /** Next step in the empty state, such as clearing the filters. */
  emptyAction?: { label: string; onClick: () => void };

  rowClassName?: (row: T, index: number) => string;
  /** 36px rows, for the audit log. */
  compact?: boolean;

  /** @deprecated Use `selection`. */
  selectable?: boolean;
  /** @deprecated Use `selection`. */
  selectedIds?: string[];
  /** @deprecated Use `selection`. */
  onSelectRow?: (id: string) => void;
  /** @deprecated Use `selection`. */
  onSelectAllRows?: () => void;
  /** @deprecated The header is always sticky. */
  stickyHeader?: boolean;
  /** @deprecated The page scrolls, not the table. */
  maxHeight?: string;
  /** @deprecated Use `label`. */
  scrollLabel?: string;
  /** @deprecated Use `label`. */
  mobileLabel?: string;
}

const BELOW = { sm: css.belowSm, md: css.belowMd, lg: css.belowLg, xl: css.belowXl };

/** One place on the phone for every column. */
function placesOf(columns: TableColumn<any>[]): MobilePlace[] {
  const places = columns.map((column): MobilePlace | undefined => {
    if (column.mobile) return column.mobile;
    if (column.mobilePriority === 'actions' || column.key === 'actions') return 'actions';
    if (column.mobilePriority === 'primary') return 'title';
    return column.mobilePriority === 'hidden' ? 'hidden' : undefined;
  });
  const free = (['title', 'subtitle', 'trailing'] as const).filter((place) => !places.includes(place));
  return places.map((place) => place ?? free.shift() ?? 'hidden');
}

const cellClass = (column: TableColumn<any>, place: MobilePlace) =>
  clsx(
    place !== 'hidden' && css[place],
    column.hideBelow && BELOW[column.hideBelow],
    column.numeric && 'tabular-nums',
    column.className
  );

/** On a wide screen a name needs no more, and the eye should not travel far to the next column. */
const TITLE_MAX = '26.25rem';

/**
 * The width of the title column once all columns are there: what the others
 * leave, up to TITLE_MAX. Then the last column takes the rest. Undefined when
 * another column shares the free space.
 */
function titleWidth(columns: TableColumn<any>[], places: MobilePlace[], hasCheck: boolean): string | undefined {
  const others = columns.filter((_, i) => places[i] !== 'title').map((column) => column.width?.replace('%', 'cqi'));
  if (others.length === 0 || others.length === columns.length || others.includes(undefined)) return undefined;
  if (columns[places.indexOf('title')].width || places.at(-1) === 'title') return undefined;
  return `min(${TITLE_MAX}, 100cqi - ${[...others, ...(hasCheck ? ['var(--edge-pad)'] : [])].join(' - ')})`;
}

const alignOf = (column: TableColumn<any>) => (column.align === 'left' ? undefined : column.align);

/** Controls inside a row keep their own clicks and keys. */
const OWN_CONTROL = 'a, button, input, select, textarea, label, [contenteditable], [popover], dialog';

interface RowProps {
  row: any;
  index: number;
  rowKey: string;
  columns: TableColumn<any>[];
  places: MobilePlace[];
  className?: string;
  /** Name for the checkbox; undefined when rows cannot be selected. */
  selectLabel?: string;
  isSelected: boolean;
  isOpen: boolean;
  /** undefined: the row takes no focus. */
  tabIndex?: 0 | -1;
}

const Row = memo(function Row({ row, index, rowKey, columns, places, className, selectLabel, isSelected, isOpen, tabIndex }: RowProps) {
  return (
    <tr
      data-index={index}
      data-key={rowKey}
      data-open={isOpen || undefined}
      data-selected={isSelected || undefined}
      aria-selected={tabIndex !== undefined && selectLabel ? isSelected : undefined}
      aria-current={isOpen || undefined}
      tabIndex={tabIndex}
      className={clsx(css.row, className)}
    >
      {selectLabel && (
        <td className={css.check}>
          <Checkbox
            checked={isSelected}
            readOnly
            tabIndex={tabIndex === undefined ? undefined : -1}
            aria-label={`Select ${selectLabel}`}
            className="flex h-full w-full justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          />
        </td>
      )}
      {columns.map((column, i) => (
        <td key={column.key} data-align={alignOf(column)} className={cellClass(column, places[i])}>
          {column.render ? column.render(row[column.key], row, index) : (row[column.key] ?? '—')}
        </td>
      ))}
    </tr>
  );
});

function TableRender<T = any>(
  {
    className,
    columns,
    data,
    keyExtractor,
    label,
    onRowClick,
    openId = null,
    selection,
    rowLabel,
    groupLabel,
    groupHeading,
    onSort,
    sortKey,
    sortDirection,
    isLoading: isFirstLoading = false,
    isUpdating = false,
    skeletonRows = 12,
    error = null,
    errorTitle,
    onRetry,
    emptyMessage = 'Nothing here yet',
    emptyDescription,
    emptyIcon,
    emptyAction,
    rowClassName,
    compact = false,
    selectable = false,
    selectedIds = [],
    onSelectRow,
    onSelectAllRows,
    stickyHeader: _stickyHeader,
    maxHeight: _maxHeight,
    scrollLabel,
    mobileLabel,
    ...props
  }: TableProps<T>,
  ref: React.Ref<HTMLTableElement>
) {
  const headRef = useRef<HTMLTableSectionElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  /** The row that arrow keys start from, and the one stop of the table for Tab. */
  const [activeKey, setActiveKey] = useState<string | null>(null);
  /** Where a range with Shift begins, and what was selected before it. */
  const range = useRef<{ from: string; before: string[] } | null>(null);

  // "Nothing found" was the answer to the former question.
  const isLoading = isFirstLoading || (isUpdating && data.length === 0);
  const isGrid = !!onRowClick;
  const canSelect = !!selection || selectable;
  const selected: ReadonlySet<string> = selection?.ids ?? new Set(selectedIds);
  const keys = data.map(keyExtractor);
  const places = useMemo(() => placesOf(columns), [columns]);
  const titleKey = columns[places.indexOf('title')]?.key;
  const capped = titleWidth(columns, places, canSelect);
  const hasIcon = columns.some((column, i) => column.leadingIcon && places[i] === 'title');
  const surface = {
    'data-capped': capped ? true : undefined,
    style: { '--title-width': capped, '--title-indent': hasIcon ? '1.5rem' : undefined } as CSSProperties,
  };

  const activeIndex = Math.max(0, keys.indexOf(activeKey ?? openId ?? ''));
  const rowAt = (index: number) => bodyRef.current?.querySelector<HTMLElement>(`tr[data-index="${index}"]`);

  const focusRow = (index: number) => {
    const row = rowAt(index);
    if (!row) return;
    row.focus({ preventScroll: true });
    row.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  };

  // The focus follows the open object, not the key: with unsaved changes the
  // inspector may refuse to go on. When it closes, the focus returns to its row.
  const wasOpen = useRef(openId);
  useEffect(() => {
    const previous = wasOpen.current;
    wasOpen.current = openId;
    if (!isGrid || previous === openId) return;
    const index = keys.indexOf(openId ?? previous ?? '');
    if (index < 0) return;
    setActiveKey(keys[index]);
    const focused = document.activeElement;
    const inList = !!focused && !!bodyRef.current?.contains(focused);
    const lost = !focused || focused === document.body || !!focused.closest('[data-inspector]');
    if (inList) focusRow(index);
    // A sheet gives the focus back to the row it was opened from, so go to the right one after that.
    else if (!openId && lost) requestAnimationFrame(() => focusRow(index));
    // Moved on by the buttons of the inspector: the open row stays in sight.
    else if (openId) rowAt(index)?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  });

  const toggle = (index: number) => {
    const key = keys[index];
    if (!selection) {
      onSelectRow?.(key);
      return;
    }
    range.current = { from: key, before: [...selection.ids].filter((id) => id !== key) };
    selection.toggle(key);
  };

  const selectTo = (index: number) => {
    if (!selection) return toggle(index);
    range.current ??= { from: keys[activeIndex], before: [...selection.ids] };
    const from = Math.max(0, keys.indexOf(range.current.from));
    const [first, last] = from < index ? [from, index] : [index, from];
    selection.set([...range.current.before, ...keys.slice(first, last + 1)]);
  };

  const handleClick = (e: MouseEvent<HTMLTableSectionElement>) => {
    const target = e.target as Element;
    const row = target.closest<HTMLElement>('tr[data-index]');
    if (!row || !onRowClick || e.defaultPrevented || target.closest(OWN_CONTROL)) return;
    // The end of marking text is not a click on the row.
    const marked = window.getSelection();
    if (marked && !marked.isCollapsed && row.contains(marked.anchorNode)) return;
    const index = Number(row.dataset.index);
    if (canSelect && e.shiftKey) selectTo(index);
    else if (canSelect && (e.ctrlKey || e.metaKey)) toggle(index);
    else onRowClick(data[index], index);
    setActiveKey(keys[index]);
  };

  const headControls = () => [...(headRef.current?.querySelectorAll<HTMLElement>('button, input') ?? [])];
  const handleHeadKeyDown = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (!isGrid) return;
    const controls = headControls();
    const at = controls.indexOf(e.target as HTMLElement);
    if (e.key === 'ArrowDown') focusRow(activeIndex);
    else if (e.key === 'ArrowRight') controls[at + 1]?.focus();
    else if (e.key === 'ArrowLeft') controls[at - 1]?.focus();
    else return;
    e.preventDefault();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    if (!onRowClick || e.defaultPrevented) return;
    const target = e.target as Element;
    const row = target.closest<HTMLElement>('tr[data-index]');
    if (!row) return;
    const index = Number(row.dataset.index);
    if (target !== row) {
      // From a control in the row back to the row.
      if (e.key === 'Escape' && !target.closest('[popover]')) {
        e.preventDefault();
        focusRow(index);
      }
      return;
    }

    const isPlain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const goTo = (next: number) => {
      e.preventDefault();
      const to = Math.min(Math.max(next, 0), data.length - 1);
      if (e.shiftKey && canSelect) selectTo(to);
      else range.current = null;
      if (openId !== null && !e.shiftKey && to !== index) onRowClick(data[to], to);
      else {
        setActiveKey(keys[to]);
        focusRow(to);
      }
    };

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && selection) {
      e.preventDefault();
      selection.set(keys);
      return;
    }
    if (!isPlain) return;
    switch (e.key) {
      case 'ArrowDown':
      case 'j':
      case 'J':
        return goTo(index + 1);
      case 'ArrowUp':
        // The header is above the first row, also for the keyboard.
        if (index === 0 && !e.shiftKey && headControls().length > 0) {
          e.preventDefault();
          return (headControls().find((control) => control.closest('[aria-sort$="ending"]')) ?? headControls()[0]).focus();
        }
        return goTo(index - 1);
      case 'k':
      case 'K':
        return goTo(index - 1);
      case 'Home':
        return goTo(0);
      case 'End':
        return goTo(data.length - 1);
      case 'Enter':
        e.preventDefault();
        // Once more on the open row: go into the inspector.
        if (keys[index] === openId) document.querySelector<HTMLElement>('[data-inspector] h2')?.focus();
        else onRowClick(data[index], index);
        return;
      case ' ':
      case 'x':
      case 'X':
        if (!canSelect) return;
        e.preventDefault();
        return e.shiftKey ? selectTo(index) : toggle(index);
      case 'F10':
      case 'ContextMenu': {
        if (e.key === 'F10' && !e.shiftKey) return;
        const menu = row.querySelector<HTMLElement>('[aria-haspopup="menu"]');
        if (!menu) return;
        e.preventDefault();
        return menu.click();
      }
      case 'Escape':
        // With an open inspector the first Escape belongs to it.
        if (openId !== null || !selection?.count) return;
        e.preventDefault();
        return selection.clear();
    }
  };

  const loadedSelected = keys.filter((key) => selected.has(key)).length;
  const allSelected = keys.length > 0 && loadedSelected === keys.length;
  const selectAll = () => {
    if (!selection) onSelectAllRows?.();
    else if (allSelected) selection.clear();
    else selection.add(keys);
  };

  const sort = (column: TableColumn<T>) => {
    const first = column.firstDirection ?? 'asc';
    const next = sortKey === column.key ? (sortDirection === 'asc' ? 'desc' : 'asc') : first;
    onSort?.(column.key, next);
  };

  const head = (
    <thead ref={headRef} onKeyDown={handleHeadKeyDown}>
      <tr>
        {canSelect && (
          <th scope="col" className={css.check}>
            <Checkbox
              checked={allSelected}
              indeterminate={loadedSelected > 0 && !allSelected}
              onChange={selectAll}
              disabled={isLoading}
              tabIndex={isGrid ? -1 : undefined}
              aria-label="Select all loaded rows"
              className="flex h-full w-full justify-center"
            />
          </th>
        )}
        {columns.map((column, i) => {
          const isSorted = !!column.sortable && sortKey === column.key;
          const direction = isSorted ? sortDirection : (column.firstDirection ?? 'asc');
          const Arrow = direction === 'desc' ? ChevronDown : ChevronUp;
          return (
            <th
              key={column.key}
              scope="col"
              data-align={alignOf(column)}
              aria-sort={!column.sortable ? undefined : !isSorted ? 'none' : sortDirection === 'desc' ? 'descending' : 'ascending'}
              className={clsx(cellClass(column, places[i]))}
              style={column.width ? { width: column.width } : undefined}
            >
              {column.sortable ? (
                <button
                  type="button"
                  onClick={() => sort(column)}
                  tabIndex={isGrid ? -1 : undefined}
                  className={clsx(css.sort, 'inline-link', column.align === 'right' && 'flex-row-reverse')}
                  aria-label={`Sort by ${typeof column.header === 'string' ? column.header : column.key}`}
                >
                  <span className="truncate">{column.header}</span>
                  <Arrow aria-hidden="true" />
                </button>
              ) : (
                column.header
              )}
            </th>
          );
        })}
      </tr>
    </thead>
  );

  const name = label ?? mobileLabel ?? scrollLabel;

  // A failure must never look like an empty list.
  if (error && !isLoading) return <ErrorState title={errorTitle} message={error} onRetry={onRetry} />;
  if (data.length === 0 && !isLoading) {
    return <EmptyState icon={emptyIcon} title={emptyMessage} description={emptyDescription} secondaryAction={emptyAction} />;
  }

  if (isLoading) {
    return (
      <div className={clsx(css.frame, className)}>
        <span role="status" className="sr-only">
          Loading…
        </span>
        {/* The real header and rows of the real height, so nothing moves when the rows come. */}
        <table {...surface} aria-hidden="true" inert data-interactive={isGrid || undefined} data-compact={compact || undefined} className={css.table}>
          {head}
          <tbody>
            {Array.from({ length: skeletonRows }, (_, index) => (
              <tr key={index} className={css.row}>
                {canSelect && <td className={css.check} />}
                {columns.map((column, i) => (
                  <td key={column.key} data-align={alignOf(column)} className={cellClass(column, places[i])}>
                    {places[i] !== 'actions' && (
                      <Skeleton
                        height={10}
                        rounded="sm"
                        className="inline-block max-w-full align-middle"
                        width={places[i] === 'title' ? `${[62, 46, 74, 54, 68][index % 5]}%` : `${[52, 40, 60][(index + i) % 3]}%`}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={clsx(css.frame, className)} data-updating={isUpdating || undefined} aria-busy={isUpdating || undefined}>
      <table
        {...surface}
        ref={ref}
        role={isGrid ? 'grid' : undefined}
        aria-label={name}
        aria-multiselectable={isGrid && canSelect ? true : undefined}
        data-interactive={isGrid || undefined}
        data-selecting={selected.size > 0 || undefined}
        data-compact={compact || undefined}
        className={css.table}
        {...props}
      >
        {head}
        <tbody
          ref={bodyRef}
          onClick={handleClick}
          // Shift and click would mark the text between the two rows.
          onMouseDown={(e) => {
            if (isGrid && e.shiftKey) e.preventDefault();
          }}
          onKeyDown={handleKeyDown}
          onFocus={(e) => {
            const key = (e.target as Element).closest<HTMLElement>('tr[data-index]')?.dataset.key;
            if (key !== undefined && key !== activeKey) setActiveKey(key);
          }}
          onChange={(e) => {
            const cell = (e.target as Element).closest(`td:first-child`);
            const row = cell?.closest<HTMLElement>('tr[data-index]');
            if (!canSelect || !row || !(e.target as Element).matches('input[type="checkbox"]')) return;
            const index = Number(row.dataset.index);
            if ((e.nativeEvent as globalThis.MouseEvent).shiftKey) selectTo(index);
            else toggle(index);
            // Arrow keys go on from here.
            if (isGrid) row.focus({ preventScroll: true });
          }}
        >
          {data.map((row, index) => {
            const rowKey = keys[index];
            const title = titleKey ? row[titleKey as keyof T] : undefined;
            const group = groupLabel?.(row);
            const cells = (
              <Row
                key={rowKey}
                row={row}
                index={index}
                rowKey={rowKey}
                columns={columns}
                places={places}
                className={rowClassName?.(row, index)}
                selectLabel={
                  canSelect
                    ? (rowLabel?.(row) ?? (typeof title === 'string' && title ? title : `row ${index + 1}`))
                    : undefined
                }
                isSelected={selected.has(rowKey)}
                isOpen={rowKey === openId}
                tabIndex={!isGrid ? undefined : index === activeIndex ? 0 : -1}
              />
            );
            if (group === undefined || (index > 0 && groupLabel?.(data[index - 1]) === group)) return cells;
            return [
              <tr key={`group-${rowKey}`} className={css.group}>
                {/* One cell, as wide as the table: a colSpan would count columns that are hidden now, and give them room. */}
                <td>
                  <div>{groupHeading?.(row) ?? group}</div>
                </td>
              </tr>,
              cells,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

const Table = forwardRef(TableRender) as <T = any>(
  props: TableProps<T> & { ref?: React.Ref<HTMLTableElement> }
) => React.ReactElement | null;

export default Table;

export interface DataTableProps<T = any> extends TableProps<T> {
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
    pageSizeOptions?: number[];
  };
}

/** A table with pages below it. Lists that load on scroll use `ListFooter` instead. */
export function DataTable<T>({ pagination, ...tableProps }: DataTableProps<T>) {
  return (
    <>
      <Table {...tableProps} />
      {pagination && pagination.total > 0 && <Pagination {...pagination} />}
    </>
  );
}

function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, pageSizeOptions = [25, 50, 100] }: NonNullable<DataTableProps['pagination']>) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  // Typed text, until Enter or leaving the field: 12 must not pass through page 1.
  const [typed, setTyped] = useState<string | null>(null);
  const field = 'h-[var(--control-h-sm)] rounded-[var(--radius-sm)] border border-[var(--color-border-control)] bg-transparent text-xs text-[var(--color-text-primary)] pointer-coarse:min-h-11';

  const apply = () => {
    const next = Number.parseInt(typed ?? '', 10);
    setTyped(null);
    if (next >= 1 && next <= pages && next !== page) onPageChange(next);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 text-xs tabular-nums text-[var(--color-text-secondary)]">
      <div className="flex items-center gap-4">
        <p>
          Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, total)} of {total}
        </p>
        {onPageSizeChange && (
          <label className="flex items-center gap-2">
            Rows
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label="Rows per page"
              className={clsx(field, 'px-1.5')}
            >
              {pageSizeOptions.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={() => onPageChange(page - 1)} disabled={page <= 1}>
          Previous
        </Button>
        <span className="flex items-center gap-1.5 px-1">
          Page
          <input
            inputMode="numeric"
            value={typed ?? String(page)}
            onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
            onBlur={apply}
            onKeyDown={(e) => {
              if (e.key === 'Enter') apply();
            }}
            aria-label="Current page"
            className={clsx(field, 'w-10 text-center')}
          />
          of {pages}
        </span>
        <Button variant="ghost" size="sm" onClick={() => onPageChange(page + 1)} disabled={page >= pages}>
          Next
        </Button>
      </div>
    </div>
  );
}
