import { ReactNode } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { AlertTriangle, Ban, CheckCircle2, Clock, Lock, XCircle, type LucideIcon } from 'lucide-react';

export type BadgeVariant = 'default' | 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info';
export type BadgeSize = 'xs' | 'sm' | 'md';

export interface BadgeProps {
  children: ReactNode;
  /** `default`, `neutral` and `info` look the same: grey says "a fact", colour says "look here". */
  variant?: BadgeVariant;
  size?: BadgeSize;
  /** Leading icon, sized to the badge. */
  icon?: ReactNode;
  className?: string;
}

const VARIANTS: Record<BadgeVariant, string> = {
  default: 'bg-[var(--color-badge-neutral-bg)] text-[var(--color-badge-neutral-text)]',
  neutral: 'bg-[var(--color-badge-neutral-bg)] text-[var(--color-badge-neutral-text)]',
  info: 'bg-[var(--color-badge-info-bg)] text-[var(--color-badge-info-text)]',
  primary: 'bg-[var(--color-badge-primary-bg)] text-[var(--color-badge-primary-text)]',
  success: 'bg-[var(--color-badge-success-bg)] text-[var(--color-badge-success-text)]',
  warning: 'bg-[var(--color-badge-warning-bg)] text-[var(--color-badge-warning-text)]',
  error: 'bg-[var(--color-badge-error-bg)] text-[var(--color-badge-error-text)]',
};

const SIZES: Record<BadgeSize, string> = {
  xs: 'h-[1.125rem] gap-1 px-1.5 [&_svg]:size-3',
  sm: 'h-5 gap-1 px-2 [&_svg]:size-3',
  md: 'h-6 gap-1.5 px-2.5 [&_svg]:size-3.5',
};

/** A pill for the exception. A normal state is plain text. */
export default function Badge({ children, variant = 'default', size = 'sm', className, icon }: BadgeProps) {
  return (
    <span
      className={twMerge(
        'inline-flex shrink-0 items-center rounded-full align-middle text-xs leading-none font-medium whitespace-nowrap',
        SIZES[size],
        VARIANTS[variant],
        className
      )}
    >
      {icon && <span className="inline-flex shrink-0" aria-hidden="true">{icon}</span>}
      {children}
    </span>
  );
}

export type StatusBadgeStatus = 'active' | 'disabled' | 'locked' | 'expiring' | 'expired' | 'pending' | 'error' | 'warning' | 'success';

export interface StatusBadgeProps {
  status: StatusBadgeStatus;
  /** Replaces the default word. */
  text?: string;
  size?: BadgeSize;
}

const STATUS: Record<StatusBadgeStatus, { text: string; variant?: BadgeVariant; icon?: LucideIcon }> = {
  // Without a variant: plain text, in a list and in a header alike.
  active: { text: 'Enabled' },
  disabled: { text: 'Disabled', icon: Ban },
  locked: { text: 'Locked', variant: 'error', icon: Lock },
  expiring: { text: 'Expiring', variant: 'warning', icon: Clock },
  expired: { text: 'Expired', variant: 'warning', icon: Clock },
  pending: { text: 'Pending', variant: 'warning', icon: Clock },
  error: { text: 'Error', variant: 'error', icon: XCircle },
  warning: { text: 'Warning', variant: 'warning', icon: AlertTriangle },
  success: { text: 'Success', variant: 'success', icon: CheckCircle2 },
};

/** The state of an object, always as a word. Only what needs a person gets a pill. */
export function StatusBadge({ status, text, size = 'sm' }: StatusBadgeProps) {
  const { text: word, variant, icon: Icon } = STATUS[status];
  if (!variant) {
    return (
      <span className={clsx('inline-flex h-5 items-center gap-1.5 align-top whitespace-nowrap', size === 'xs' ? 'text-xs' : 'text-sm', Icon ? 'text-[var(--color-text-tertiary)]' : 'text-[var(--color-text-secondary)]')}>
        {Icon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
        {text || word}
      </span>
    );
  }
  return (
    <Badge variant={variant} size={size} icon={Icon && <Icon />}>
      {text || word}
    </Badge>
  );
}
