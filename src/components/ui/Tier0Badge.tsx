'use client';

import { ShieldAlert } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface Tier0BadgeProps {
  size?: 'xs' | 'sm';
  showLabel?: boolean;
  className?: string;
}

/**
 * Tier0Badge
 *
 * Prominent visual safeguard identifying Tier-0 Active Directory security assets
 * (Domain Admins, Enterprise Admins, Schema Admins, Domain Controllers, Administrator, KRBTGT).
 */
export default function Tier0Badge({
  size = 'xs',
  showLabel = true,
  className,
}: Tier0BadgeProps) {
  const sizeClasses = {
    xs: 'px-1.5 py-0.5 text-[0.6875rem] gap-1',
    sm: 'px-2 py-0.5 text-xs gap-1.5',
  };

  const iconSizes = {
    xs: 'h-3 w-3',
    sm: 'h-3.5 w-3.5',
  };

  return (
    <span
      title="Tier-0: controls the domain or a domain controller"
      className={twMerge(
        clsx(
          'inline-flex items-center font-semibold rounded-[var(--radius-sm)] border select-none',
          'bg-[var(--color-tint-warning-bg)] text-[var(--color-tint-warning-text)] border-[var(--color-badge-warning-border)]',
          'transition-colors duration-[var(--duration-fast)]',
          sizeClasses[size],
          className
        )
      )}
    >
      <ShieldAlert
        className={clsx('shrink-0', iconSizes[size])}
        aria-hidden="true"
      />
      {showLabel && <span>Tier-0</span>}
    </span>
  );
}
