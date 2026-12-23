/**
 * Card — surface primitive for the dashboard.

 *
 * Two exports:
 *  - `Card`       resting surface: bg-primary, hairline border, radius-lg,
 *                 shadow-sm. Optional `interactive` (hover lift + pointer) and
 *                 `padding` (sm/md/lg). Compose header/body/footer via children.
 *  - `MetricCard` dashboard stat: tinted icon tile + label + large tabular
 *                 value (+ optional delta). Renders `—` when value is unknown,
 *                 a skeleton while loading, and links via next/link when `href`.
 *
 * Token-driven only — no raw hex / Tailwind palette literals.
 */

import { HTMLAttributes, forwardRef, isValidElement, ReactNode } from 'react';
import Link from 'next/link';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { TrendingUp, TrendingDown, type LucideIcon } from 'lucide-react';
import Skeleton from './Skeleton';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Hover lift + pointer cursor (for clickable cards). */
  interactive?: boolean;
  /** Internal padding. Use `none` to control padding via composed children. */
  padding?: CardPadding;
  children?: ReactNode;
}

const paddingStyles: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-6',
};

const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ interactive = false, padding = 'md', className, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={twMerge(
          clsx(
            '@container bg-[var(--color-bg-primary)] border border-[var(--color-border-primary)]',
            'rounded-[var(--radius-xl)] shadow-[var(--shadow-xs)]',
            paddingStyles[padding],
            interactive && [
              'cursor-pointer transition-[box-shadow,translate] duration-[var(--duration-fast)] ease-out',
              'hover:shadow-[var(--shadow-md)] hover:-translate-y-0.5',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]',
              'motion-reduce:transition-none motion-reduce:hover:translate-y-0',
            ],
            className
          )
        )}
        {...props}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';

export default Card;

// ── Optional composition slots ───────────────────────────────────────────────
// Lightweight helpers for the header/body/footer pattern when not using a bare
// `padding` Card. All token-driven; consumers may also just nest plain markup.

export function CardHeader({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={twMerge(
        'flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--color-border-primary)]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardBody({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={twMerge('p-4', className)} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={twMerge(
        'flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--color-border-primary)]',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

// ── MetricCard ───────────────────────────────────────────────────────────────

export type MetricTone = 'primary' | 'success' | 'warning' | 'error' | 'info';

export interface MetricCardProps {
  /** Short label above the value. */
  label: string;
  /** The metric. `null`/`undefined` renders an em dash (unknown). */
  value: ReactNode | number | null | undefined;
  /** Leading icon shown in a tinted tile. */
  icon?: LucideIcon | ReactNode;
  /** Optional delta indicator (e.g. "+12%" or "-3"). */
  delta?: {
    value: ReactNode;
    /** Direction drives the trend icon + tone. `neutral` shows no arrow. */
    direction?: 'up' | 'down' | 'neutral';
    /** When true, a downward delta is "good" (e.g. fewer errors). */
    invert?: boolean;
  };
  /** Tint applied to the icon tile. */
  tone?: MetricTone;
  /** Show a skeleton placeholder instead of the value. */
  loading?: boolean;
  /** If provided, the whole card becomes a link (interactive hover). */
  href?: string;
  className?: string;
}

const toneTile: Record<MetricTone, string> = {
  primary: 'bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)]',
  success: 'bg-[var(--color-tint-success-bg)] text-[var(--color-tint-success-text)]',
  warning: 'bg-[var(--color-tint-warning-bg)] text-[var(--color-tint-warning-text)]',
  error: 'bg-[var(--color-tint-error-bg)] text-[var(--color-tint-error-text)]',
  info: 'bg-[var(--color-tint-info-bg)] text-[var(--color-tint-info-text)]',
};

function renderIcon(icon: MetricCardProps['icon']): ReactNode {
  if (!icon) return null;
  // Already an instantiated element (e.g. `<Users />`) — render as-is.
  if (isValidElement(icon)) return icon;
  // Otherwise it's a component reference (LucideIcon is a forwardRef object,
  // so `typeof` is `'object'` — checking for function alone is not enough).
  const Icon = icon as LucideIcon;
  return <Icon className="h-5 w-5" aria-hidden="true" />;
}

export function MetricCard({
  label,
  value,
  icon,
  delta,
  tone = 'primary',
  loading = false,
  href,
  className,
}: MetricCardProps) {
  const isUnknown = value === null || value === undefined;
  const direction = delta?.direction ?? 'neutral';
  // "good" = up unless inverted; drives the delta color (color-never-alone: arrow + text).
  const goodWhenUp = !delta?.invert;
  const isGood =
    direction === 'neutral'
      ? null
      : (direction === 'up') === goodWhenUp;

  const deltaTone =
    isGood === null
      ? 'text-[var(--color-text-tertiary)]'
      : isGood
        ? 'text-[var(--color-tint-success-text)]'
        : 'text-[var(--color-tint-error-text)]';

  const TrendIcon =
    direction === 'up' ? TrendingUp : direction === 'down' ? TrendingDown : null;

  const inner = (
    <div className="flex items-start gap-4">
      {icon && (
        <div
          className={clsx(
            'flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[var(--radius-md)]',
            toneTile[tone]
          )}
          aria-hidden="true"
        >
          {renderIcon(icon)}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm text-[var(--color-text-secondary)]">
          {label}
        </p>
        {loading ? (
          <Skeleton width={80} height={28} rounded="md" className="mt-2" />
        ) : (
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums leading-tight text-[var(--color-text-primary)]">
              {isUnknown ? '—' : value}
            </span>
            {delta && !isUnknown && (
              <span className={clsx('inline-flex items-center gap-0.5 text-xs font-medium tabular-nums', deltaTone)}>
                {TrendIcon && <TrendIcon className="h-3.5 w-3.5" aria-hidden="true" />}
                {delta.value}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className={twMerge(
          clsx(
            'block @container bg-[var(--color-bg-primary)] border border-[var(--color-border-primary)]',
            'rounded-[var(--radius-xl)] shadow-[var(--shadow-xs)] p-4',
            'transition-[box-shadow,translate] duration-[var(--duration-fast)] ease-out',
            'hover:shadow-[var(--shadow-md)] hover:-translate-y-0.5',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]',
            'motion-reduce:transition-none motion-reduce:hover:translate-y-0',
            className
          )
        )}
      >
        {inner}
      </Link>
    );
  }

  return (
    <Card padding="md" className={className}>
      {inner}
    </Card>
  );
}
