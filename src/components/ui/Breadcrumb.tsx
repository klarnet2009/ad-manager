import { Fragment } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { twMerge } from 'tailwind-merge';

export interface BreadcrumbItem {
  label: string;
  /** Leave it out for the current page, the last item. */
  href?: string;
}

export interface BreadcrumbProps {
  /** The way here, from the page of the navigation down. */
  items: BreadcrumbItem[];
  className?: string;
}

export default function Breadcrumb({ items, className }: BreadcrumbProps) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className={twMerge('min-w-0', className)}>
      <ol className="flex min-w-0 items-center gap-1 text-sm">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <Fragment key={`${item.label}-${index}`}>
              <li className={isLast ? 'min-w-0 truncate' : 'flex-none'}>
                {isLast || !item.href ? (
                  <span aria-current={isLast ? 'page' : undefined} className="text-[var(--color-text-secondary)]">
                    {item.label}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    className="inline-link rounded-[4px] text-[var(--color-text-tertiary)] transition-colors duration-[var(--duration-fast)] hover:text-[var(--color-text-primary)]"
                  >
                    {item.label}
                  </Link>
                )}
              </li>
              {!isLast && (
                <li aria-hidden="true" className="flex-none">
                  <ChevronRight className="size-3.5 text-[var(--color-text-tertiary)]" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
