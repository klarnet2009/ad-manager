'use client';

import type { Ref } from 'react';
import type { InfiniteList } from '@/hooks/useInfiniteList';
import Button from './Button';
import Spinner from './Spinner';

/**
 * End of a list that loads on scroll. After a failure the person decides:
 * the page must not observe `ref` for more rows while there is an error.
 */
export default function ListFooter({
  ref,
  isLoadingMore,
  error,
  onRetry,
}: {
  ref?: Ref<HTMLDivElement>;
  isLoadingMore: boolean;
  /** What failed. The rows that are loaded stay on screen. */
  error?: string | null;
  onRetry: () => void;
}) {
  return (
    <div ref={ref} className="flex min-h-px justify-center text-sm text-[var(--color-text-secondary)]">
      {isLoadingMore ? (
        <span className="inline-flex items-center gap-2 py-3">
          <Spinner size="sm" label="" />
          Loading more…
        </span>
      ) : error ? (
        <span role="alert" className="inline-flex items-center gap-2 py-3">
          {error}
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </span>
      ) : null}
    </div>
  );
}

/** The same for a list from `useInfiniteList`. `what` names the rows: "users". */
export function InfiniteListFooter({
  list,
  what,
}: {
  list: Pick<InfiniteList<unknown, any>, 'sentinel' | 'isLoadingMore' | 'failed' | 'retry'>;
  what: string;
}) {
  const { sentinel, isLoadingMore, failed, retry } = list;
  return (
    <ListFooter
      ref={sentinel}
      isLoadingMore={isLoadingMore}
      error={
        failed === 'more' ? `More ${what} could not be loaded.` : failed === 'refresh' ? 'The list could not be read again. It may be out of date.' : null
      }
      onRetry={retry}
    />
  );
}
