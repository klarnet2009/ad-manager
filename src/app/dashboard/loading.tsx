import { Skeleton } from '@/components/ui';

/** Placeholder of the dashboard, and of the pages below it that have none of their own. */
export default function DashboardLoading() {
  return (
    <div aria-busy="true" className="space-y-6">
      <div className="space-y-2">
        <Skeleton width={160} height={28} rounded="md" />
        <Skeleton width={220} height={16} rounded="sm" />
      </div>
      <div className="grid grid-cols-1 gap-6 @4xl/workspace:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <Skeleton height={64} rounded="lg" />
          <Skeleton height={270} rounded="lg" />
        </div>
        <Skeleton height={180} rounded="lg" />
      </div>
    </div>
  );
}
