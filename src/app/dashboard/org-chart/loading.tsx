import { ListToolbar, PageHeader, Skeleton } from '@/components/ui';
import { CANVAS_PAGE, ChartSkeleton } from './skeletons';

export default function OrgChartLoading() {
  return (
    <div className={CANVAS_PAGE} aria-busy="true">
      <PageHeader title="Org chart" />
      <ListToolbar search={<Skeleton rounded="md" className="h-[var(--toolbar-h)]" />} />
      <div className="-mx-[var(--page-x)] flex min-h-0 flex-1 flex-col border-t border-[var(--color-border-primary)]">
        <ChartSkeleton />
      </div>
    </div>
  );
}
