'use client';

import { ReactNode } from 'react';

export interface PageHeaderProps {
  /** Page title — rendered as the visible h1. */
  title: ReactNode;
  /** Optional one-line description under the title. */
  subtitle?: ReactNode;
  /** Optional breadcrumb / eyebrow rendered above the title. */
  breadcrumb?: ReactNode;
  /** Right-aligned actions (buttons, filters). */
  actions?: ReactNode;
  /** Optional content rendered below the header row (tabs, stat strip). */
  children?: ReactNode;
  className?: string;
}

/**
 * Unified page header.
 *
 * Every dashboard screen uses this so the top of every page is consistent:
 * breadcrumb → title (h1) + subtitle on the left, actions on the right, with
 * an optional slot below for tabs or a stat strip.
 */
export default function PageHeader({
  title,
  subtitle,
  breadcrumb,
  actions,
  children,
  className,
}: PageHeaderProps) {
  return (
    <div className={className ?? ''}>
      {breadcrumb && <div className="mb-2">{breadcrumb}</div>}
      {/* Short actions stay beside the title at every width; long ones wrap below it. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-40">
          <h1 className="text-2xl font-semibold text-[var(--color-text-primary)] text-balance break-words">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{subtitle}</p>
          )}
        </div>
        {actions && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
