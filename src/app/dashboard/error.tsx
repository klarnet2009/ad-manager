'use client';

/** Error boundary for `/dashboard/*`: the page fails, the navigation around it stays. */
import { useEffect } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import PageMessage from '@/components/layout/PageMessage';
import { Button } from '@/components/ui';
import { buttonClasses } from '@/components/ui/classes';

export default function DashboardError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const queries = useQueryClient();
  useEffect(() => {
    console.error('[DashboardError]', error);
  }, [error]);

  // An answer that the page cannot show would fail again, so the page asks for new ones.
  const tryAgain = () => {
    queries.removeQueries({ type: 'inactive' });
    retry();
  };

  return (
    <div role="alert" className="mx-auto max-w-[22.5rem] pt-[min(18vh,10rem)]">
      <PageMessage
        title="This page could not be displayed"
        errorId={error?.digest}
        actions={
          <>
            <Button onClick={tryAgain}>Try again</Button>
            <Link href="/dashboard" className={buttonClasses({ variant: 'outline' })}>Go to Home</Link>
          </>
        }
      >
        AD Manager hit an unexpected error while showing this page. The other pages still work.
      </PageMessage>
    </div>
  );
}
