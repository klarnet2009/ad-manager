import { Skeleton } from '@/components/ui';

/** Fills the page panel down to its edge, over the bottom padding of <main>. */
export const CANVAS_PAGE = '-mb-24 flex h-[calc(100%+6rem)] flex-col md:-mb-8 md:h-[calc(100%+2rem)]';

const box = 'rounded-[var(--radius-lg)] bg-[var(--color-bg-primary)] shadow-[var(--shadow-ring)]';

export function ChartSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center overflow-hidden bg-[color-mix(in_oklab,var(--color-bg-secondary)_50%,var(--color-bg-primary))] p-8">
      <Name className={`${box} w-52`} />
      <span className="h-13 w-px bg-[var(--color-border-secondary)]" />
      <div className="flex gap-6">
        {[3, 5, 4].map((rows) => (
          <div key={rows} className={`${box} w-52`}>
            {Array.from({ length: rows }, (_, index) => (
              <Name key={index} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Name({ className = '' }: { className?: string }) {
  return (
    <div className={`flex h-13 flex-col justify-center gap-2 px-3.5 ${className}`}>
      <Skeleton width="62%" height={10} />
      <Skeleton width="44%" height={8} />
    </div>
  );
}
