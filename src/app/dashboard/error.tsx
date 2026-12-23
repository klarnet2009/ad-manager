'use client';

/** Error boundary for `/dashboard/*`: the page fails, the navigation around it stays. */
import { useEffect } from 'react';
import Link from 'next/link';
import PageMessage from '@/components/layout/PageMessage';
import { Button } from '@/components/ui';
import { buttonClasses } from '@/components/ui/classes';

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[DashboardError]', error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto max-w-[22.5rem] pt-[min(18vh,10rem)]">
      <PageMessage
        title="This page could not be displayed"
        errorId={error?.digest}
        actions={
          <>
            <Button onClick={() => reset()}>Try again</Button>
            <Link href="/dashboard" className={buttonClasses({ variant: 'outline' })}>Go to Home</Link>
          </>
        }
      >
        AD Manager hit an unexpected error while showing this page. The other pages still work.
      </PageMessage>
    </div>
  );
}
