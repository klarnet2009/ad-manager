'use client';

import Link from 'next/link';
import { Search } from 'lucide-react';
import PageMessage from '@/components/layout/PageMessage';
import { Button } from '@/components/ui';
import { buttonClasses } from '@/components/ui/classes';

/** A wrong address inside the product. The navigation stays, and the search is one step away. */
export default function DashboardNotFound() {
  return (
    <div className="mx-auto max-w-[22.5rem] pt-[min(18vh,10rem)]">
      <PageMessage
        title="Page not found"
        actions={
          <>
            <Link href="/dashboard" className={buttonClasses()}>Go to Home</Link>
            <Button
              variant="outline"
              leftIcon={<Search className="size-4" aria-hidden="true" />}
              // The shell opens its search for this key.
              onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}
            >
              Search
            </Button>
          </>
        }
      >
        No page exists at this address. It may have moved, or the link has a typing mistake.
      </PageMessage>
    </div>
  );
}
