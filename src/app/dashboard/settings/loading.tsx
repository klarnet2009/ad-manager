import { PageHeader, Skeleton } from '@/components/ui';

export default function SettingsLoading() {
  return (
    <div aria-busy="true">
      <PageHeader title="Settings" />
      <div className="mt-5 space-y-4 @3xl/workspace:ms-[14rem]">
        <Skeleton width={180} height={14} />
        <Skeleton width={320} height={10} />
      </div>
    </div>
  );
}
