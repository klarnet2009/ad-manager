import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  rounded?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'full';
  className?: string;
}

const ROUNDED = {
  none: 'rounded-none',
  sm: 'rounded-[4px]',
  md: 'rounded-[var(--radius-sm)]',
  lg: 'rounded-[var(--radius-lg)]',
  xl: 'rounded-[var(--radius-xl)]',
  full: 'rounded-full',
};

/**
 * Stands where the content will be, with its size, so nothing jumps. A bar is
 * as high as the letters (10 to 12px), not as the line. Still under reduced
 * motion.
 */
export default function Skeleton({ width, height, rounded = 'sm', className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={twMerge(
        clsx(
          'max-w-full bg-[var(--color-skeleton-bg)]',
          'motion-safe:animate-[shimmer_1.8s_linear_infinite] motion-safe:bg-[linear-gradient(90deg,transparent_35%,var(--color-nav-hover)_50%,transparent_65%)] motion-safe:bg-[length:200%_100%]',
          ROUNDED[rounded]
        ),
        className
      )}
      style={{ width, height }}
    />
  );
}

export interface SkeletonTextProps {
  lines?: number;
  /** Width in percent, one for all lines or one per line. */
  width?: number | number[];
  size?: 'xs' | 'sm' | 'base' | 'lg';
  className?: string;
}

const LINE = { xs: 'h-2 my-1', sm: 'h-2.5 my-[0.3125rem]', base: 'h-3 my-1.5', lg: 'h-3.5 my-[0.3125rem]' };

/** Lines of text. The last one is shorter, as the last line of a paragraph is. */
export function SkeletonText({ lines = 3, width, size = 'sm', className }: SkeletonTextProps) {
  const widthOf = (i: number) =>
    Array.isArray(width) ? width[i % width.length] : width ?? (lines > 1 && i === lines - 1 ? 60 : 100);
  return (
    <div className={className}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={`${widthOf(i)}%`} className={LINE[size]} />
      ))}
    </div>
  );
}

export interface SkeletonTableProps {
  rows?: number;
  columns?: number;
  hasHeader?: boolean;
  className?: string;
}

// Names differ in length; equal bars look like a grid, not like a list.
const NAME_WIDTHS = [62, 48, 71, 55, 66, 44, 58];

/** Rows of a list in their real height: header 32px, rows 44px. */
export function SkeletonTable({ rows = 5, columns = 4, hasHeader = true, className }: SkeletonTableProps) {
  const row = (key: string, height: string, width: (column: number) => number) => (
    <div key={key} className={clsx('flex items-center gap-6 border-b border-[var(--color-border-subtle)] px-[var(--page-x)]', height)}>
      {Array.from({ length: columns }, (_, c) => (
        <div key={c} className={c === 0 ? 'flex-[2]' : 'flex-1'}>
          <Skeleton width={`${width(c)}%`} height={10} />
        </div>
      ))}
    </div>
  );
  return (
    <div className={twMerge('w-full', className)}>
      {hasHeader && row('header', 'h-8', () => 30)}
      {Array.from({ length: rows }, (_, r) => row(String(r), 'h-[var(--row-h)]', (c) => (c === 0 ? NAME_WIDTHS[r % NAME_WIDTHS.length] : 45 + ((r + c) % 3) * 10)))}
    </div>
  );
}

export interface SkeletonFieldProps {
  label?: boolean;
  className?: string;
}

export function SkeletonField({ label = true, className }: SkeletonFieldProps) {
  return (
    <div className={className}>
      {label && <Skeleton width={80} height={10} className="mt-1 mb-2.5" />}
      <Skeleton width="100%" className="h-[var(--control-h)] rounded-[var(--radius-md)]" />
    </div>
  );
}
