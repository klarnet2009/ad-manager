import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui';

/** Facts with their names on the left, one line each. For reading, not for editing. */
export function FactList({ children }: { children: ReactNode }) {
  return (
    <dl className="divide-y divide-[var(--color-border-subtle)] border-y border-[var(--color-border-primary)] text-sm">{children}</dl>
  );
}

export function Fact({ label, isLoading = false, children }: { label: string; isLoading?: boolean; children?: ReactNode }) {
  const isEmpty = children === undefined || children === null || children === '';
  return (
    <div className="grid gap-x-4 py-2.5 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-[var(--color-text-secondary)]">{label}</dt>
      <dd className={`min-w-0 break-words ${isEmpty ? 'text-[var(--color-text-tertiary)]' : 'text-[var(--color-text-primary)]'}`}>
        {isLoading ? <Skeleton width={180} height={10} className="my-[0.3125rem]" /> : isEmpty ? '—' : children}
      </dd>
    </div>
  );
}
