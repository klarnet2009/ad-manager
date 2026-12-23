import type { ReactNode } from 'react';
import BrandMark from './BrandMark';

/**
 * Every page outside the product except the setup: signing in, a wrong address,
 * a failure. One column of 400px on the canvas, the mark above and one panel.
 * It starts at a fixed distance from the top and grows only downward, so a
 * message in the panel does not move what is above it.
 */
export default function EntryFrame({ children }: { children: ReactNode }) {
  return (
    <div className="h-dvh overflow-y-auto bg-[var(--color-bg-secondary)]">
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[27rem] px-4 pt-[clamp(1.5rem,18vh,18rem)] pb-12 outline-none max-sm:pt-[clamp(1.5rem,10vh,5rem)]">
        <div className="mb-7 flex flex-col items-center gap-3 text-xl font-semibold tracking-[-0.02em] text-[var(--color-text-primary)]">
          <BrandMark size="lg" />
          AD Manager
        </div>
        <div className="rounded-[var(--radius-xl)] bg-[var(--color-bg-primary)] p-7 shadow-[var(--shadow-ring)] max-sm:p-5">{children}</div>
      </main>
    </div>
  );
}
