import { ReactNode } from 'react';

import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  CheckCircle2,
  Circle,
  Lock,
  Clock,
  Ban,
  AlertTriangle,
  XCircle,
  type LucideIcon,
} from 'lucide-react';

export type BadgeVariant = 
  | 'default' 
  | 'primary' 
  | 'success' 
  | 'warning' 
  | 'error' 
  | 'info'
  | 'neutral';

export type BadgeSize = 'xs' | 'sm' | 'md';

export interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  size?: BadgeSize;
  className?: string;
  /** Add dot indicator before text */
  dot?: boolean;
  /** Pulse animation on dot */
  pulse?: boolean;
  /** Remove background, show only text with border */
  outline?: boolean;
  /** Pill-shaped badge (default) */
  pill?: boolean;
  /** Optional leading icon (sized to badge size). Takes precedence over `dot`. */
  icon?: ReactNode;
}

// Each variant uses the semantic badge tokens (defined in tokens.css with
// light-dark()) so badges remain readable in both themes. Do NOT use
// raw palette steps (var(--color-success-100) etc.) — those are mode-
// agnostic and become unreadable in dark mode.
const variantStyles = {
  default: {
    solid:   'bg-[var(--color-badge-default-bg)] text-[var(--color-badge-default-text)]',
    outline: 'border-[var(--color-badge-default-border)] text-[var(--color-badge-default-text)]',
    dot:     'bg-[var(--color-badge-default-dot)]',
  },
  primary: {
    solid:   'bg-[var(--color-badge-primary-bg)] text-[var(--color-badge-primary-text)]',
    outline: 'border-[var(--color-badge-primary-border)] text-[var(--color-badge-primary-text)]',
    dot:     'bg-[var(--color-badge-primary-dot)]',
  },
  success: {
    solid:   'bg-[var(--color-badge-success-bg)] text-[var(--color-badge-success-text)]',
    outline: 'border-[var(--color-badge-success-border)] text-[var(--color-badge-success-text)]',
    dot:     'bg-[var(--color-badge-success-dot)]',
  },
  warning: {
    solid:   'bg-[var(--color-badge-warning-bg)] text-[var(--color-badge-warning-text)]',
    outline: 'border-[var(--color-badge-warning-border)] text-[var(--color-badge-warning-text)]',
    dot:     'bg-[var(--color-badge-warning-dot)]',
  },
  error: {
    solid:   'bg-[var(--color-badge-error-bg)] text-[var(--color-badge-error-text)]',
    outline: 'border-[var(--color-badge-error-border)] text-[var(--color-badge-error-text)]',
    dot:     'bg-[var(--color-badge-error-dot)]',
  },
  info: {
    solid:   'bg-[var(--color-badge-info-bg)] text-[var(--color-badge-info-text)]',
    outline: 'border-[var(--color-badge-info-border)] text-[var(--color-badge-info-text)]',
    dot:     'bg-[var(--color-badge-info-dot)]',
  },
  neutral: {
    solid:   'bg-[var(--color-badge-neutral-bg)] text-[var(--color-badge-neutral-text)]',
    outline: 'border-[var(--color-badge-neutral-border)] text-[var(--color-badge-neutral-text)]',
    dot:     'bg-[var(--color-badge-neutral-dot)]',
  },
};

const sizeStyles = {
  xs: 'text-[0.6875rem] px-1.5 py-0.5 gap-1',
  sm: 'text-xs px-2 py-0.5 gap-1.5',
  md: 'text-sm px-2.5 py-1 gap-1.5',
};

const dotSizes = {
  xs: 'h-1 w-1',
  sm: 'h-1.5 w-1.5',
  md: 'h-2 w-2',
};

const iconSizes: Record<BadgeSize, string> = {
  xs: 'h-3 w-3',
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

export default function Badge({
  children,
  variant = 'default',
  size = 'sm',
  className,
  dot = false,
  pulse = false,
  outline = false,
  pill = true,
  icon,
}: BadgeProps) {
  const styles = variantStyles[variant];

  return (
    <span
      className={twMerge(
        clsx(
          'inline-flex items-center whitespace-nowrap font-medium leading-none',
          'transition-colors duration-[var(--duration-fast)]',
          sizeStyles[size],
          pill ? 'rounded-full' : 'rounded-md',
          outline
            ? `border bg-transparent ${styles.outline}`
            : styles.solid,
          className
        )
      )}
    >
      {icon ? (
        <span className={twMerge('flex-shrink-0', iconSizes[size])} aria-hidden="true">
          {icon}
        </span>
      ) : (
        dot && (
          <span
            className={twMerge(
              clsx(
                'rounded-full flex-shrink-0',
                dotSizes[size],
                styles.dot,
                pulse && 'animate-pulse'
              )
            )}
            aria-hidden="true"
          />
        )
      )}
      {children}
    </span>
  );
}

// Status badge with predefined domain states.
// Maps an AD status → badge variant + icon (color is never alone).
export type StatusBadgeStatus =
  // Domain states
  | 'active'
  | 'inactive'
  | 'locked'
  | 'expiring'
  | 'expired'
  | 'disabled'
  // Generic states (kept for backward compatibility)
  | 'pending'
  | 'error'
  | 'warning'
  | 'success';

interface StatusBadgeProps {
  status: StatusBadgeStatus;
  text?: string;
  size?: BadgeSize;
  pulse?: boolean;
  /** Hide the leading icon (falls back to a dot for live states). */
  hideIcon?: boolean;
}

const statusConfig: Record<
  StatusBadgeStatus,
  { variant: BadgeVariant; text: string; icon: LucideIcon; dot: boolean }
> = {
  active: { variant: 'success', text: 'Active', icon: CheckCircle2, dot: true },
  inactive: { variant: 'neutral', text: 'Inactive', icon: Circle, dot: false },
  locked: { variant: 'error', text: 'Locked', icon: Lock, dot: false },
  expiring: { variant: 'warning', text: 'Expiring', icon: Clock, dot: true },
  expired: { variant: 'warning', text: 'Expired', icon: Clock, dot: false },
  disabled: { variant: 'neutral', text: 'Disabled', icon: Ban, dot: false },
  pending: { variant: 'warning', text: 'Pending', icon: Clock, dot: true },
  error: { variant: 'error', text: 'Error', icon: XCircle, dot: true },
  warning: { variant: 'warning', text: 'Warning', icon: AlertTriangle, dot: false },
  success: { variant: 'success', text: 'Success', icon: CheckCircle2, dot: false },
};

export function StatusBadge({
  status,
  text,
  size = 'sm',
  pulse = false,
  hideIcon = false,
}: StatusBadgeProps) {
  const config = statusConfig[status];
  const Icon = config.icon;
  return (
    <Badge
      variant={config.variant}
      size={size}
      icon={hideIcon ? undefined : <Icon className="h-full w-full" />}
      dot={hideIcon && config.dot}
      pulse={pulse && config.dot}
    >
      {text || config.text}
    </Badge>
  );
}

// Count badge (for notifications, etc.)
interface CountBadgeProps {
  count: number;
  max?: number;
  size?: BadgeSize;
  variant?: BadgeVariant;
}

export function CountBadge({ count, max = 99, size = 'xs', variant = 'error' }: CountBadgeProps) {
  const displayCount = count > max ? `${max}+` : count;
  
  if (count <= 0) return null;

  return (
    <Badge variant={variant} size={size} pill className="min-w-[1.25rem] justify-center tabular-nums">
      {displayCount}
    </Badge>
  );
}
