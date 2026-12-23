import { Skeleton, SkeletonTable, TABLE_SURFACE } from '@/components/ui';

// Also covers the nested policy routes, so it names no page.
export default function PoliciesLoading() {
  return (
    <div aria-busy="true">
      <Skeleton height={32} width={220} rounded="md" />
      <div className={`mt-6 ${TABLE_SURFACE}`}>
        <div className="p-4">
          <SkeletonTable rows={6} columns={4} />
        </div>
      </div>
    </div>
  );
}
