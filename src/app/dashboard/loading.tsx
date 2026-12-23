import { Skeleton } from '@/components/ui';

/** Placeholder of the pages that have none of their own: a page head and a few lines. */
export default function DashboardLoading() {
  return (
    <div aria-busy="true">
      <div className="flex h-8 items-center">
        <Skeleton width={140} height={18} />
      </div>
      <div className="mt-6 space-y-5">
        {[220, 340, 280, 310, 240].map((width) => (
          <Skeleton key={width} width={width} height={12} />
        ))}
      </div>
    </div>
  );
}
