import { Skeleton, SkeletonTable, TABLE_SURFACE } from '@/components/ui';

/** Fills the page panel down to its edge, over the bottom padding of <main>. */
export const PAGE = 'md:-mb-8 md:flex md:h-[calc(100%+2rem)] md:flex-col';

const WIDTHS = [104, 132, 88, 116, 72, 140, 96, 120, 80];

export function TreeSkeleton() {
  return (
    <div className="px-[var(--page-x)] pt-3">
      <Skeleton rounded="md" className="h-[var(--toolbar-h)]" />
      <div className="mt-2 space-y-px">
        {WIDTHS.map((width, index) => (
          <div key={width} className="flex h-8 items-center gap-2" style={{ paddingInlineStart: index === 0 ? 0 : '1.125rem' }}>
            <Skeleton width={16} height={14} />
            <Skeleton width={width} height={10} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="pt-4">
      <Skeleton width={148} height={16} className="my-1.5" />
      <Skeleton width={260} height={10} className="mt-3" />
      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 @4xl/workspace:grid-cols-4">
        {[96, 120, 104, 104].map((width, index) => (
          <div key={index}>
            <Skeleton width={64} height={8} />
            <Skeleton width={width} height={10} className="mt-2.5" />
          </div>
        ))}
      </div>
      <div className="mt-6 flex h-9 items-center gap-5 border-b border-[var(--color-border-primary)]">
        {[64, 40, 48, 72, 88].map((width) => (
          <Skeleton key={width} width={width} height={10} />
        ))}
      </div>
      <div className={TABLE_SURFACE}>
        <SkeletonTable rows={8} columns={3} />
      </div>
    </div>
  );
}
