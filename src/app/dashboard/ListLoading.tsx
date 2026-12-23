import { ListToolbar, PageHeader, Skeleton, SkeletonTable, TABLE_SURFACE } from '@/components/ui';

/** Placeholder of a list page. Same rhythm as the page, so nothing moves when the data arrives. */
export default function ListLoading({ title, subtitle = 'Loading…' }: { title: string; subtitle?: string }) {
  return (
    <div aria-busy="true">
      <PageHeader title={title} subtitle={subtitle} />
      <ListToolbar search={<Skeleton height={36} rounded="md" className="max-sm:h-11!" />} />
      <div className={TABLE_SURFACE}>
        <div className="p-4">
          <SkeletonTable rows={8} columns={5} />
        </div>
      </div>
    </div>
  );
}
