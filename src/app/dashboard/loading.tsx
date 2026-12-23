'use client';

import { usePathname } from 'next/navigation';
import HomeFrame from '@/components/home/HomeFrame';
import { NAV_SECTIONS, PASSKEYS } from '@/components/layout/navigation';
import { PageHeader, Skeleton } from '@/components/ui';

/** Placeholder of the pages that have none of their own: the real title, and a few lines. */
export default function DashboardLoading() {
  const pathname = usePathname();
  if (pathname === '/dashboard') return <HomeFrame />;
  const page = [...NAV_SECTIONS.flatMap(({ items }) => items), PASSKEYS].find(({ href }) => href === pathname);
  return (
    <div aria-busy="true">
      <PageHeader title={page?.label ?? <Skeleton width={140} height={18} className="my-[0.4375rem]" />} />
      <div className="mt-6 space-y-5">
        {[220, 340, 280, 310, 240].map((width) => (
          <Skeleton key={width} width={width} height={10} />
        ))}
      </div>
    </div>
  );
}
