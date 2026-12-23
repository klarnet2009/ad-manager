import type { ReactNode } from 'react';
import BrandMark from '@/components/layout/BrandMark';

/**
 * The frame of the setup: the shell of the product with the steps in the place
 * of the navigation. The content starts at a fixed distance from the top and
 * only grows downward.
 */
export default function SetupFrame({ steps, children }: { steps: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-dvh overflow-hidden bg-[var(--color-bg-secondary)]">
      <div className="flex w-[var(--sidebar-width)] shrink-0 flex-col p-2 max-xl:w-[var(--sidebar-collapsed-width)] max-md:hidden">
        <div className="flex h-11 shrink-0 items-center gap-2.5 px-1.5 max-xl:justify-center max-xl:px-0">
          <BrandMark />
          <span className="text-sm font-semibold tracking-[-0.01em] text-[var(--color-text-primary)] max-xl:sr-only">AD Manager</span>
        </div>
        <div className="mt-4 max-xl:hidden">{steps}</div>
      </div>

      <div className="flex min-w-0 flex-1 p-[var(--panel-gap)] ps-0 max-md:p-0">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--color-bg-primary)] md:rounded-[var(--radius-xl)] md:shadow-[var(--shadow-ring)]">
          <div className="flex h-13 shrink-0 items-center gap-2.5 border-b border-[var(--color-border-primary)] px-4 text-sm font-semibold md:hidden">
            <BrandMark />
            AD Manager
          </div>
          <main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto px-[var(--page-x)] pb-12 outline-none">
            <div className="mx-auto w-full max-w-[40rem] pt-6 md:pt-[min(9vh,5rem)]">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
