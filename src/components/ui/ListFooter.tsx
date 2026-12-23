'use client';

import type { Ref } from 'react';
import { Loader2 } from 'lucide-react';
import Button from './Button';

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
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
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
