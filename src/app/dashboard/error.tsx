'use client';

/**
 * Error boundary for `/dashboard/*`: the page fails, the navigation around it stays.
 */
import { useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[DashboardError]', error);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center text-center" role="alert">
      <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">This page could not be displayed</h1>
      <p className="mt-2 max-w-md text-sm text-[var(--color-text-secondary)]">
        AD Manager hit an unexpected error while showing this page. Try again, or open another page.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
        <Button onClick={() => reset()}>Try again</Button>
        <Link
          href="/dashboard"
          className="inline-flex items-center rounded-[var(--radius-sm)] text-sm font-medium text-[var(--color-text-link)] hover:text-[var(--color-text-link-hover)]"
        >
          Go to the dashboard
        </Link>
      </div>
      {error?.digest && (
        <p className="mt-6 text-xs text-[var(--color-text-tertiary)]">
          Error ID: <code className="select-all font-mono">{error.digest}</code>
        </p>
      )}
    </div>
  );
}
