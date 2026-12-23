'use client';

import { ListToolbar, PageHeader, Skeleton, SkeletonTable, Table, TABLE_SURFACE } from '@/components/ui';
import type { TableColumn } from '@/components/ui/Table';

/**
 * Placeholder of a list page, in the rhythm of the page, so that nothing moves
 * when the data comes. With the `columns` of the page it draws the real header.
 */
export default function ListLoading({ title, subtitle, columns }: { title: string; subtitle?: string; columns?: TableColumn<any>[] }) {
  return (
    <div aria-busy="true">
      <PageHeader title={title} subtitle={subtitle} />
      <ListToolbar search={<Skeleton rounded="md" className="h-[var(--toolbar-h)] pointer-coarse:h-11" />} />
      {columns ? (
        <Table columns={columns} data={[]} keyExtractor={() => ''} isLoading />
      ) : (
        <div className={TABLE_SURFACE}>
          <SkeletonTable rows={12} columns={5} />
        </div>
      )}
    </div>
  );
}
