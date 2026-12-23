import { Loader2 } from 'lucide-react';
export default function RootLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--color-bg-secondary)]">
      <Loader2 className="h-6 w-6 animate-spin text-[var(--color-text-tertiary)]" aria-label="Loading" />
    </div>
  );
}
