import type { Metadata } from 'next';
import Link from 'next/link';
import EntryFrame from '@/components/layout/EntryFrame';
import PageMessage from '@/components/layout/PageMessage';
import { buttonClasses } from '@/components/ui/classes';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <EntryFrame>
      <PageMessage title="Page not found" actions={<Link href="/dashboard" className={buttonClasses()}>Go to AD Manager</Link>}>
        No page exists at this address. Check it for a typing mistake.
      </PageMessage>
    </EntryFrame>
  );
}
