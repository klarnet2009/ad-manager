/**
 * Breadcrumb.

 *
 * Renders the real navigation path on nested pages (OU detail, user detail,
 * etc.). Semantics:
 *   - wrapped in `<nav aria-label="Breadcrumb">`
 *   - an ordered list (`<ol>`) of items
 *   - every item except the last is a link (`href`); the last item is the
 *     current page, marked `aria-current="page"` and rendered as plain text
 *   - chevron separators (lucide `ChevronRight`) are `aria-hidden`
 *
 * Token-styled: links use `text-tertiary` and brighten to `text-primary` on
 * hover; the current page is `text-primary`. Fully token-driven, dark-mode safe.
 */

import { Fragment } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface BreadcrumbItem {
  /** Visible label for this crumb. */
  label: string;
  /** Link target. Omit on the last (current) item. */
  href?: string;
}

export interface BreadcrumbProps {
  /** Ordered path, root first, current page last. */
  items: BreadcrumbItem[];
  className?: string;
}

export default function Breadcrumb({ items, className }: BreadcrumbProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className={twMerge('min-w-0', className)}>
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <Fragment key={`${item.label}-${index}`}>
              <li className={clsx('inline-flex items-center', isLast ? 'min-w-0' : 'flex-none')}>
                {isLast || !item.href ? (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={clsx(
                      'truncate font-medium',
                      isLast
                        ? 'text-[var(--color-text-primary)]'
                        : 'text-[var(--color-text-tertiary)]'
                    )}
                  >
                    {item.label}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    className={clsx(
                      'inline-flex items-center rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)]',
                      'transition-colors duration-[var(--duration-fast)] hover:text-[var(--color-text-primary)]',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]'
                    )}
                  >
                    {item.label}
                  </Link>
                )}
              </li>
              {!isLast && (
                <li aria-hidden="true" className="inline-flex items-center">
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--color-text-tertiary)]" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
