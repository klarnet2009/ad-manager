import { clsx } from 'clsx';

import { twMerge } from 'tailwind-merge';

export interface SkeletonProps {
  /** Width of the skeleton */
  width?: string | number;
  /** Height of the skeleton */
  height?: string | number;
  /** Border radius */
  rounded?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'full';
  /** Custom class names */
  className?: string;
  /** Animation variant */
  animation?: 'pulse' | 'shimmer' | 'none';
}

const roundedStyles = {
  none: 'rounded-none',
  sm: 'rounded-[var(--radius-sm)]',
  md: 'rounded-[var(--radius-md)]',
  lg: 'rounded-[var(--radius-lg)]',
  xl: 'rounded-[var(--radius-xl)]',
  full: 'rounded-[var(--radius-full)]',
};

// Base = neutral skeleton token. Shimmer/pulse motion is opt-in and gated by
// prefers-reduced-motion (motion-safe/motion-reduce variants) so the surface
// goes static — never animating — for users who request reduced motion.
//
// The shimmer is composed from Tailwind utilities (not the global `.skeleton`
// class) precisely so the `motion-safe:` variant can gate it: under reduced
// motion only the flat `--color-skeleton-bg` base remains. The `shimmer`
// keyframes are defined globally in globals.css.
const animationStyles = {
  shimmer: clsx(
    'motion-safe:bg-[linear-gradient(90deg,var(--color-skeleton-bg)_25%,var(--color-bg-hover)_50%,var(--color-skeleton-bg)_75%)]',
    'motion-safe:bg-[length:200%_100%]',
    'motion-safe:animate-[shimmer_1.5s_infinite]'
  ),
  pulse: 'motion-safe:animate-pulse',
  none: '',
};

export default function Skeleton({
  width,
  height,
  rounded = 'md',
  className,
  animation = 'shimmer',
}: SkeletonProps) {
  const style: React.CSSProperties = {
    width: typeof width === 'number' ? `${width}px` : width,
    height: typeof height === 'number' ? `${height}px` : height,
  };

  return (
    <div
      className={twMerge(
        clsx(
          // Flat base color is always present; the shimmer gradient layers on
          // top of it only when motion is allowed.
          'bg-[var(--color-skeleton-bg)]',
          roundedStyles[rounded],
          animationStyles[animation],
          className
        )
      )}
      style={style}
      aria-hidden="true"
    />
  );
}

// Text skeleton
interface SkeletonTextProps {
  lines?: number;
  /** Average width of lines (0-100%) */
  width?: number | number[];
  size?: 'xs' | 'sm' | 'base' | 'lg';
  className?: string;
}

const textSizes = {
  xs: 'h-3',
  sm: 'h-4',
  base: 'h-5',
  lg: 'h-6',
};

export function SkeletonText({ lines = 3, width, size = 'base', className }: SkeletonTextProps) {
  const widths = Array.isArray(width)
    ? width
    : Array(lines).fill(width || 100);

  return (
    <div className={twMerge('space-y-2', className)}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton
          key={i}
          width={`${widths[i % widths.length]}%`}
          className={textSizes[size]}
          rounded="sm"
        />
      ))}
    </div>
  );
}

// Circle/Avatar skeleton
interface SkeletonCircleProps {
  size?: number;
  className?: string;
}

export function SkeletonCircle({ size = 40, className }: SkeletonCircleProps) {
  return (
    <Skeleton
      width={size}
      height={size}
      rounded="full"
      className={className}
    />
  );
}

// Card skeleton
interface SkeletonCardProps {
  hasImage?: boolean;
  lines?: number;
  className?: string;
}

export function SkeletonCard({ hasImage = true, lines = 3, className }: SkeletonCardProps) {
  return (
    <div
      className={twMerge(
        'bg-[var(--color-bg-primary)] border border-[var(--color-border-primary)] rounded-[var(--radius-lg)] p-4',
        className
      )}
    >
      {hasImage && (
        <Skeleton width="100%" height={160} rounded="lg" className="mb-4" />
      )}
      <SkeletonText lines={lines} size="sm" />
    </div>
  );
}

// Table skeleton
interface SkeletonTableProps {
  rows?: number;
  columns?: number;
  hasHeader?: boolean;
  className?: string;
}

export function SkeletonTable({
  rows = 5,
  columns = 4,
  hasHeader = true,
  className,
}: SkeletonTableProps) {
  return (
    <div className={twMerge('w-full', className)}>
      {/* Header */}
      {hasHeader && (
        <div className="flex gap-4 pb-4 mb-4 border-b border-[var(--color-border-primary)]">
          {Array.from({ length: columns }).map((_, i) => (
            <Skeleton
              key={`header-${i}`}
              width={`${100 / columns}%`}
              height={20}
              rounded="sm"
            />
          ))}
        </div>
      )}

      {/* Rows */}
      <div className="space-y-4">
        {Array.from({ length: rows }).map((_, rowIndex) => (
          <div key={rowIndex} className="flex gap-4 items-center">
            {Array.from({ length: columns }).map((_, colIndex) => (
              <Skeleton
                key={`${rowIndex}-${colIndex}`}
                width={`${100 / columns}%`}
                height={16}
                rounded="sm"
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// Stat card skeleton
interface SkeletonStatProps {
  className?: string;
}

export function SkeletonStat({ className }: SkeletonStatProps) {
  return (
    <div
      className={twMerge(
        'bg-[var(--color-bg-primary)] border border-[var(--color-border-primary)] rounded-[var(--radius-lg)] p-6',
        className
      )}
    >
      <Skeleton width={120} height={16} rounded="sm" className="mb-4" />
      <Skeleton width={80} height={36} rounded="md" />
    </div>
  );
}

// Form field skeleton
interface SkeletonFieldProps {
  label?: boolean;
  className?: string;
}

export function SkeletonField({ label = true, className }: SkeletonFieldProps) {
  return (
    <div className={twMerge('space-y-2', className)}>
      {label && <Skeleton width={80} height={16} rounded="sm" />}
      <Skeleton width="100%" height={40} rounded="md" />
    </div>
  );
}
