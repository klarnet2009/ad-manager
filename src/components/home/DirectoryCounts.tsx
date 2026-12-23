import Link from 'next/link';
import { Skeleton } from '@/components/ui';
import type { DashboardStats } from '@/lib/types/dto';

const COUNTS: { label: string; href: string; of: (stats: DashboardStats) => number | null }[] = [
  { label: 'Enabled users', href: '/dashboard/users?status=enabled', of: (stats) => stats.enabledUsers },
  { label: 'Disabled users', href: '/dashboard/users?status=disabled', of: (stats) => stats.disabledUsers },
  { label: 'Groups', href: '/dashboard/groups', of: (stats) => stats.totalGroups },
  { label: 'Computers', href: '/dashboard/computers', of: (stats) => stats.totalComputers },
  { label: 'Organizational units', href: '/dashboard/structure', of: (stats) => stats.organizationalUnits },
];

/** How large the directory is. Every number opens its list. A narrow page shows them as rows. */
export default function DirectoryCounts({ stats, isLoading }: { stats: DashboardStats | undefined; isLoading: boolean }) {
  return (
    <ul
      aria-label="In this directory"
      className="grid border-y border-[var(--color-border-primary)] @max-xl/workspace:divide-y @max-xl/workspace:divide-[var(--color-border-subtle)] @xl/workspace:grid-cols-[repeat(4,minmax(0,1fr))_minmax(max-content,1fr)] @xl/workspace:py-2"
    >
      {COUNTS.map(({ label, href, of }, index) => (
        <li key={href} className="relative min-w-0 @xl/workspace:not-first:before:absolute @xl/workspace:not-first:before:inset-y-2 @xl/workspace:not-first:before:start-0 @xl/workspace:not-first:before:w-px @xl/workspace:not-first:before:bg-[var(--color-border-primary)]">
          <Link
            href={href}
            // The first number stands on the left edge of the page, like the title above it.
            className={`${index === 0 ? '@xl/workspace:-ms-3' : '@xl/workspace:ms-1'} flex h-11 items-center justify-between gap-2 rounded-[var(--radius-sm)] transition-colors duration-[var(--duration-fast)] active:bg-[var(--color-press)] @xl/workspace:me-1 @xl/workspace:h-14 @xl/workspace:flex-col-reverse @xl/workspace:items-start @xl/workspace:justify-center @xl/workspace:gap-0.5 @xl/workspace:px-3 @xl/workspace:hover:bg-[var(--color-nav-hover)]`}
          >
            <span className="text-sm text-[var(--color-text-secondary)] @xl/workspace:text-xs">{label}</span>
            <span className="flex h-6 items-center font-semibold tabular-nums tracking-[-0.01em] text-[var(--color-text-primary)] @xl/workspace:text-lg">
              {isLoading ? <Skeleton width={28} height={12} /> : ((stats && of(stats))?.toLocaleString('en') ?? '—')}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
