import type { ReactNode } from 'react';
import Link from 'next/link';
import { Skeleton } from '@/components/ui';

/**
 * One part of the home page with its heading. The heading takes the focus when
 * the row that had it is gone. A quiet part says itself what it is.
 */
export function HomeSection({ id, title, link, children }: { id: string; title: string; link?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="group/part relative min-w-0">
      <div className="flex h-8 items-center justify-between gap-3 group-has-data-quiet/part:sr-only">
        <h2 id={`${id}-heading`} tabIndex={-1} className="rounded-[var(--radius-sm)] text-sm font-semibold text-[var(--color-text-primary)] outline-none">
          {title}
        </h2>
        {link && <QuietLink {...link} what={title} />}
      </div>
      {children}
    </section>
  );
}

/** `what` tells links with the same word apart for a screen reader. */
export function QuietLink({ href, label, what }: { href: string; label: string; what: string }) {
  return (
    <Link
      href={href}
      aria-label={`${label}: ${what}`}
      className="-me-2 inline-flex h-7 shrink-0 items-center rounded-[var(--radius-sm)] px-2 text-xs font-medium text-[var(--color-text-secondary)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-nav-hover)] hover:text-[var(--color-text-primary)] active:bg-[var(--color-press)] pointer-coarse:h-11"
    >
      {label}
    </Link>
  );
}

/**
 * One line of a list. The link covers the whole row and an action lies on top of
 * it. The fill under the pointer reaches a little over the text on both sides.
 */
export function HomeRow({ href, children, action }: { href: string; children: ReactNode; action?: ReactNode }) {
  return (
    <li
      className="relative isolate flex min-h-[var(--row-h)] items-center gap-3 border-b pointer-coarse:min-h-14 border-[var(--color-border-subtle)] before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-[var(--radius-sm)] has-[a:hover]:before:bg-[var(--color-nav-hover)] has-[a:active]:before:bg-[var(--color-press)] last:border-b-0"
    >
      <Link href={href} className="min-w-0 flex-1 outline-none after:absolute after:-inset-x-2 after:inset-y-0 after:rounded-[var(--radius-sm)] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-[var(--color-border-focus)] pointer-coarse:min-h-0!">
        {children}
      </Link>
      {action && <div className="relative flex min-w-[7.5rem] shrink-0 justify-end @max-xl/workspace:min-w-0">{action}</div>}
    </li>
  );
}

export function HomeSkeleton({ rows, twoLines = false }: { rows: number; twoLines?: boolean }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className={`flex flex-col justify-center gap-2.5 border-b border-[var(--color-border-subtle)] last:border-b-0 ${twoLines ? 'h-15' : 'h-[var(--row-h)]'}`}
        >
          <Skeleton width={`${[58, 44, 66, 50][i % 4]}%`} height={10} />
          {twoLines && <Skeleton width="22%" height={8} />}
        </div>
      ))}
    </div>
  );
}
