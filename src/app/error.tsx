'use client';

/** Error boundary for the pages outside the product: sign-in and setup. */
import { useEffect } from 'react';
import EntryFrame from '@/components/layout/EntryFrame';
import PageMessage from '@/components/layout/PageMessage';
import { Button } from '@/components/ui';

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[RouteError]', error);
  }, [error]);

  return (
    <EntryFrame>
      <div role="alert">
        <PageMessage title="This page could not be displayed" actions={<Button onClick={() => reset()}>Try again</Button>} errorId={error?.digest}>
          AD Manager hit an unexpected error. If it happens again, look for the error ID in the server log.
        </PageMessage>
      </div>
    </EntryFrame>
  );
}
