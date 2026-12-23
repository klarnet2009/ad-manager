'use client';

/** Error boundary for the pages outside the dashboard: sign-in and setup. */
import { useEffect } from 'react';
import { Button } from '@/components/ui';

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[RouteError]', error);
  }, [error]);

  return (
    <main id="main-content" className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <div role="alert">
        <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">This page could not be displayed</h1>
        <p className="mt-2 max-w-md text-sm text-[var(--color-text-secondary)]">
          AD Manager hit an unexpected error. Try again. If it happens again, check the server log.
        </p>
      </div>
      <Button className="mt-6" onClick={() => reset()}>
        Try again
      </Button>
      {error?.digest && (
        <p className="mt-6 text-xs text-[var(--color-text-tertiary)]">
          Error ID: <code className="select-all font-mono">{error.digest}</code>
        </p>
      )}
    </main>
  );
}
