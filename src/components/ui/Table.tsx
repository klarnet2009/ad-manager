'use client';

import { HTMLAttributes, forwardRef, ReactNode } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { ChevronUp, ChevronDown, ArrowUpDown } from 'lucide-react';
import { SkeletonTable } from './Skeleton';
import EmptyState, { ErrorState } from './EmptyState';
import { TABLE_SURFACE } from './classes';

export interface TableColumn<T = Record<string, unknown>> {
  key: string;
  header: ReactNode;
  render?: (value: any, row: T, index: number) => ReactNode;

  sortable?: boolean;
  width?: string;
  align?: 'left' | 'center' | 'right';
  className?: string;
  /** Render cell value with tabular figures (counts, dates, numbers). */
  numeric?: boolean;
  /** Controls how this column is represented in the dedicated mobile card view. */
  mobilePriority?: 'primary' | 'detail' | 'hidden' | 'actions';
  /** Short label used in mobile card metadata. Defaults to a string header or key. */
  mobileLabel?: ReactNode;
}

export interface TableProps<T = Record<string, unknown>> extends HTMLAttributes<HTMLTableElement> {

  columns: TableColumn<T>[];
  data: T[];
  keyExtractor: (row: T, index: number) => string;
  onRowClick?: (row: T, index: number) => void;
  onSort?: (key: string, direction: 'asc' | 'desc') => void;
  sortKey?: string;
  sortDirection?: 'asc' | 'desc';
  emptyMessage?: string;
  emptyDescription?: string;
  emptyIcon?: ReactNode;
  /** Next step in the empty state, such as clearing the filters. */
  emptyAction?: { label: string; onClick: () => void };
  isLoading?: boolean;
  skeletonRows?: number;
  /** Error message — renders an ErrorState (with retry) instead of the table. */
  error?: string | null;
  errorTitle?: string;
  /** Retry handler shown in the error state. */
  onRetry?: () => void;
  /** Enable row selection */
  selectable?: boolean;
  selectedIds?: string[];
  onSelectRow?: (id: string) => void;
  onSelectAllRows?: () => void;
  /** Sticky header. Pair with `maxHeight` to bound the scroll container. */
  stickyHeader?: boolean;
  /** Max height for the bounded scroll container (CSS value). Enables vertical scroll. */
  maxHeight?: string;
  /** Custom row className */
  rowClassName?: (row: T, index: number) => string;
  /** Compact table style (~36px rows vs ~40px comfortable). */
  compact?: boolean;
  /** Accessible label for the horizontal scroll region on narrow screens. */
  scrollLabel?: string;
  /** Accessible label for the dedicated mobile card list. */
  mobileLabel?: string;
}

function TableRender<T = any>(
  {
    className,
    columns,
    data,
    keyExtractor,
    onRowClick,
    onSort,
    sortKey,
    sortDirection,
    emptyMessage = 'No data available',
    emptyDescription,
    emptyIcon,
    emptyAction,
    isLoading = false,
    skeletonRows = 5,
    error = null,
    errorTitle,
    onRetry,
    selectable = false,
    selectedIds = [],
    onSelectRow,
    onSelectAllRows,
    stickyHeader = false,
    maxHeight,
    rowClassName,
    compact = false,
    scrollLabel = 'Data table. Scroll horizontally to view all columns.',
    mobileLabel = 'Data list',
    ...props
  }: TableProps<T>,
  ref: React.Ref<HTMLTableElement>
) {

    const handleSort = (key: string) => {
      if (!onSort || !columns.find((col) => col.key === key)?.sortable) return;
      const direction = sortKey === key && sortDirection === 'asc' ? 'desc' : 'asc';
      onSort(key, direction);
    };

    const allSelected = data.length > 0 && data.every((row, idx) =>
      selectedIds.includes(keyExtractor(row, idx))
    );
    const someSelected = selectedIds.length > 0 && !allSelected;

    // Enterprise density: comfortable ≈ 40px, compact ≈ 36px (density tokens).
    const cellPadding = compact ? 'px-3 py-1.5' : 'px-3 py-2.5 xl:px-4';
    const rowMinHeight = compact ? 'min-h-[var(--row-h-compact)]' : 'min-h-[var(--row-h)]';
    const rowIntrinsic = compact
      ? '[content-visibility:auto] [contain-intrinsic-size:auto_36px]'
      : '[content-visibility:auto] [contain-intrinsic-size:auto_40px]';
    const primaryColumn =
      columns.find((column) => column.mobilePriority === 'primary') ??
      columns.find(
        (column) =>
          column.mobilePriority !== 'hidden' &&
          column.mobilePriority !== 'actions' &&
          column.key !== 'actions'
      ) ??
      columns[0];
    const actionColumns = columns.filter(
      (column) => column.mobilePriority === 'actions' || column.key === 'actions'
    );
    const detailColumns = columns.filter(
      (column) =>
        column !== primaryColumn &&
        column.mobilePriority !== 'hidden' &&
        column.mobilePriority !== 'actions' &&
        column.key !== 'actions'
    );

    const renderCell = (column: TableColumn<any>, row: any, index: number) =>
      column.render
        ? column.render(row[column.key as keyof typeof row], row, index)
        : row[column.key as keyof typeof row] ?? '—';

    const mobileColumnLabel = (column: TableColumn<any>) =>
      column.mobileLabel ?? (typeof column.header === 'string' && column.header) ?? column.key;

    if (isLoading) {
      return (
        <div className={twMerge('w-full p-4', className)}>
          <SkeletonTable
            rows={skeletonRows}
            columns={columns.length + (selectable ? 1 : 0)}
          />
        </div>
      );
    }

    // Error takes precedence over empty — a failed fetch must never render as
    // "no data" (errors never silently render zeros).
    if (error) {
      return (
        <ErrorState
          title={errorTitle}
          message={error}
          onRetry={onRetry}
        />
      );
    }

    if (data.length === 0) {
      return (
        <EmptyState
          icon={emptyIcon}
          title={emptyMessage}
          description={emptyDescription}
          secondaryAction={emptyAction}
        />
      );
    }

    return (
      <div className={twMerge('w-full min-w-0', className)}>
        <ul
          className="divide-y divide-[var(--color-border-primary)] bg-[var(--color-bg-primary)] md:hidden"
          aria-label={mobileLabel}
        >
          {selectable && (
            <li className="flex min-h-12 items-center justify-between gap-3 bg-[var(--color-bg-secondary)] px-4 py-2">
              <span className="text-xs font-medium text-[var(--color-text-tertiary)]">
                {selectedIds.length > 0 ? `${selectedIds.length} selected` : `${data.length} loaded`}
              </span>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] px-2 text-sm font-medium text-[var(--color-text-secondary)]">
                <input
                  type="checkbox"
                  checked={allSelected}
                  readOnly={!onSelectAllRows}
                  ref={(input) => {
                    if (input) input.indeterminate = someSelected;
                  }}
                  onChange={onSelectAllRows}
                  className="h-4 w-4 rounded border-[var(--color-border-control)] text-[var(--color-primary-600)] focus:ring-[var(--color-primary-500)]"
                />
                Select all
              </label>
            </li>
          )}

          {data.map((row, index) => {
            const rowKey = keyExtractor(row, index);
            const isSelected = selectedIds.includes(rowKey);
            const primaryValue = primaryColumn
              ? row[primaryColumn.key as keyof typeof row]
              : rowKey;
            const selectionName =
              typeof primaryValue === 'string' || typeof primaryValue === 'number'
                ? String(primaryValue)
                : rowKey;

            return (
              <li
                key={`mobile-${rowKey}`}
                className={twMerge(
                  'px-4 py-4 [content-visibility:auto] [contain-intrinsic-size:auto_180px]',
                  isSelected && 'bg-[var(--color-tint-primary-bg)]',
                  rowClassName?.(row, index)
                )}
              >
                <article aria-labelledby={`mobile-row-${rowKey}`}>
                  <div className="flex min-w-0 items-start gap-3">
                    {selectable && (
                      <label className="-ms-2 inline-flex min-h-11 min-w-11 flex-none cursor-pointer items-center justify-center rounded-[var(--radius-md)]">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          readOnly={!onSelectRow}
                          onChange={() => onSelectRow?.(rowKey)}
                          className="h-4 w-4 rounded border-[var(--color-border-control)] text-[var(--color-primary-600)] focus:ring-[var(--color-primary-500)]"
                          aria-label={`Select ${selectionName}`}
                        />
                      </label>
                    )}

                    <div
                      id={`mobile-row-${rowKey}`}
                      role="heading"
                      aria-level={2}
                      aria-label={selectionName}
                      className="min-w-0 flex-1 text-sm font-semibold text-[var(--color-text-primary)]"
                    >
                      {primaryColumn ? renderCell(primaryColumn, row, index) : rowKey}
                    </div>

                    {actionColumns.length > 0 && (
                      <div className={clsx('-me-2 flex min-h-11 min-w-11 flex-none items-start justify-end', !selectable && '-my-3')}>
                        {actionColumns.map((column) => (
                          <div key={`${rowKey}-mobile-${column.key}`}>
                            {renderCell(column, row, index)}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {detailColumns.length > 0 && (
                    <dl className={clsx('mt-3 grid grid-cols-2 gap-x-4 gap-y-1', selectable && 'ms-9')}>
                      {detailColumns.map((column) => (
                        <div
                          key={`${rowKey}-mobile-detail-${column.key}`}
                          className="min-w-0 [grid-row:span_2] grid [grid-template-rows:subgrid]"
                        >
                          <dt className="mb-0.5 text-xs text-[var(--color-text-tertiary)]">
                            {mobileColumnLabel(column)}
                          </dt>
                          <dd
                            className={clsx(
                              'min-w-0 overflow-hidden text-sm text-[var(--color-text-secondary)]',
                              column.numeric && 'tabular-nums'
                            )}
                          >
                            {renderCell(column, row, index)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {onRowClick && (
                    <div className={clsx('mt-3 flex justify-end', selectable && 'ms-9')}>
                      <button
                        type="button"
                        onClick={() => onRowClick(row, index)}
                        className="min-h-11 rounded-[var(--radius-md)] px-3 text-sm font-medium text-[var(--color-text-link)] hover:bg-[var(--color-bg-hover)]"
                      >
                        Open details
                      </button>
                    </div>
                  )}
                </article>
              </li>
            );
          })}
        </ul>

        <div
          className={clsx(
            'scroll-edge-fade hidden w-full overflow-x-auto overscroll-x-contain md:block',
            stickyHeader && maxHeight && 'overflow-y-auto [scrollbar-gutter:stable]'
          )}
          style={maxHeight ? { maxHeight } : undefined}
          role="region"
          aria-label={scrollLabel}
          tabIndex={0}
        >
        <table
          ref={ref}
          className="w-full border-collapse"
          {...props}
        >
          <thead>
            <tr
              className={clsx(
                'bg-[var(--color-bg-secondary)]',
                // Hairline divider; sticky header gets a subtle bottom shadow so
                // it reads as a layer above the scrolling rows.
                stickyHeader
                  ? 'sticky top-0 z-[var(--z-sticky)] shadow-[var(--shadow-xs)] [&>th]:border-b [&>th]:border-[var(--color-border-primary)]'
                  : 'border-b border-[var(--color-border-primary)]'
              )}
            >
              {/* Checkbox header */}
              {selectable && (
                <th
                  className={twMerge(
                    cellPadding,
                    'text-left w-12'
                  )}
                  scope="col"
                >
                  <label className="-my-2.5 -ms-2.5 inline-flex cursor-pointer items-center justify-center p-2.5 align-middle pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      readOnly={!onSelectAllRows}
                      autoComplete="off"
                      ref={(input) => {
                        if (input) input.indeterminate = someSelected;
                      }}
                      onChange={onSelectAllRows}
                      className="h-4 w-4 rounded border-[var(--color-border-control)] text-[var(--color-primary-600)] focus:ring-[var(--color-primary-500)]"
                      aria-label="Select all rows"
                    />
                  </label>
                </th>
              )}

              {columns.map((column) => {
                const isSorted = column.sortable && sortKey === column.key;
                const ariaSort: 'ascending' | 'descending' | 'none' | undefined =
                  column.sortable
                    ? isSorted
                      ? sortDirection === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                    : undefined;
                return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={ariaSort}
                  className={twMerge(
                    cellPadding,
                    'whitespace-nowrap text-left text-xs font-medium text-[var(--color-text-tertiary)]',
                    column.width && `w-[${column.width}]`,
                    column.numeric && 'tabular-nums',
                    column.align === 'center' && 'text-center',
                    column.align === 'right' && 'text-right',
                    column.className
                  )}
                  style={{ width: column.width }}
                >
                  {column.sortable ? (
                    <button
                      type="button"
                      onClick={() => handleSort(column.key)}
                      className={clsx(
                        'flex w-full min-h-11 items-center gap-1 rounded-[var(--radius-sm)] text-left transition-colors hover:bg-[var(--color-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] sm:min-h-0',
                        column.align === 'center' && 'justify-center',
                        column.align === 'right' && 'justify-end'
                      )}
                      aria-label={`Sort by ${typeof column.header === 'string' ? column.header : column.key}`}
                    >
                      {column.header}
                      <span className="inline-flex flex-col" aria-hidden="true">
                        {sortKey === column.key ? (
                          sortDirection === 'asc' ? (
                            <ChevronUp className="h-4 w-4 text-[var(--color-text-link)]" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-[var(--color-text-link)]" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 text-[var(--color-text-tertiary)]" />
                        )}
                      </span>
                    </button>
                  ) : (
                    <div
                      className={clsx(
                        'flex items-center gap-1',
                        column.align === 'center' && 'justify-center',
                        column.align === 'right' && 'justify-end'
                      )}
                    >
                      {column.header}
                    </div>
                  )}
                </th>
                );
              })}
            </tr>
          </thead>
          {/* Clean enterprise = hairline dividers only (zebra OFF). */}
          <tbody className="divide-y divide-[var(--color-border-primary)]">
            {data.map((row, index) => {
              const rowKey = keyExtractor(row, index);
              const isSelected = selectedIds.includes(rowKey);
              const clickable = !!onRowClick;

              return (
                <tr
                  key={rowKey}
                  className={twMerge(
                    'transition-colors duration-[var(--duration-fast)]',
                    rowMinHeight,
                    rowIntrinsic,
                    // Hover row highlight (subtle) — used whether or not the row is clickable.
                    'hover:bg-[var(--color-bg-hover)]',
                    clickable && 'cursor-pointer',
                    isSelected && 'bg-[var(--color-tint-primary-bg)] hover:bg-[var(--color-badge-primary-bg)]',
                    rowClassName?.(row, index)
                  )}
                  onClick={() => onRowClick?.(row, index)}
                >
                  {/* Checkbox cell */}
                  {selectable && (
                    <td
                      className={twMerge(
                        cellPadding,
                        'w-12'
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <label className="-my-2.5 -ms-2.5 inline-flex cursor-pointer items-center justify-center p-2.5 align-middle pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          readOnly={!onSelectRow}
                          autoComplete="off"
                          onChange={() => onSelectRow?.(rowKey)}
                          className="h-4 w-4 rounded border-[var(--color-border-control)] text-[var(--color-primary-600)] focus:ring-[var(--color-primary-500)]"
                          aria-label={`Select row ${index + 1}`}
                        />
                      </label>
                    </td>
                  )}

                  {columns.map((column) => (
                    <td
                      key={`${rowKey}-${column.key}`}
                      className={twMerge(
                        cellPadding,
                        'text-sm text-[var(--color-text-primary)]',
                        column.numeric && 'tabular-nums',
                        column.align === 'center' && 'text-center',
                        column.align === 'right' && 'text-right',
                        column.className
                      )}
                    >
                      {renderCell(column, row, index)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    );
}

const Table = forwardRef(TableRender) as <T = any>(
  props: TableProps<T> & { ref?: React.Ref<HTMLTableElement> }
) => React.ReactElement | null;

export default Table;


// Table on its surface, with optional pagination
export interface DataTableProps<T = any> extends TableProps<T> {
  /** Pagination */
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange?: (pageSize: number) => void;
    pageSizeOptions?: number[];
  };
}

export function DataTable<T>({
  pagination,
  ...tableProps
}: DataTableProps<T>) {
  const totalPages = pagination ? Math.max(1, Math.ceil(pagination.total / pagination.pageSize)) : 1;
  const pageSizeOptions = pagination?.pageSizeOptions ?? [25, 50, 100];

  return (
    <div className="space-y-4">
      <div className={TABLE_SURFACE}>
        <Table {...tableProps} />
      </div>

      {/* Pagination with pageSize selector and page jump */}
      {pagination && pagination.total > 0 && (
        <div className="flex flex-col gap-3 px-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-[var(--color-text-secondary)]">
              Showing {((pagination.page - 1) * pagination.pageSize) + 1} to{' '}
              {Math.min(pagination.page * pagination.pageSize, pagination.total)} of{' '}
              {pagination.total} results
            </p>
            {pagination.onPageSizeChange && (
              <div className="flex items-center gap-1.5 text-xs text-[var(--color-text-tertiary)]">
                <span>Rows:</span>
                <select
                  value={pagination.pageSize}
                  onChange={(e) => pagination.onPageSizeChange!(Number(e.target.value))}
                  aria-label="Rows per page"
                  className="rounded border border-[var(--color-border-control)] bg-[var(--color-bg-primary)] px-2 py-1 text-xs text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] pointer-coarse:min-h-11"
                >
                  {pageSizeOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => pagination.onPageChange(pagination.page - 1)}
              disabled={pagination.page <= 1}
              className="min-h-11 px-3 py-1.5 text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] rounded-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors sm:min-h-0"
            >
              Previous
            </button>
            <div className="flex items-center gap-1 text-sm text-[var(--color-text-secondary)]">
              <span>Page</span>
              <input
                type="number"
                min={1}
                max={totalPages}
                value={pagination.page}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  if (!isNaN(val) && val >= 1 && val <= totalPages) {
                    pagination.onPageChange(val);
                  }
                }}
                aria-label="Current page"
                className="w-12 rounded border border-[var(--color-border-control)] bg-[var(--color-bg-primary)] px-1.5 py-0.5 text-center text-xs tabular-nums text-[var(--color-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] pointer-coarse:min-h-11"
              />
              <span>of {totalPages}</span>
            </div>
            <button
              onClick={() => pagination.onPageChange(pagination.page + 1)}
              disabled={pagination.page >= totalPages}
              className="min-h-11 px-3 py-1.5 text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] rounded-md disabled:opacity-50 disabled:cursor-not-allowed transition-colors sm:min-h-0"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
