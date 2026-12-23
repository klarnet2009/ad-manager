import { Button } from '@/components/ui';

/** One part of a page could not be read. It says so in its place, and never looks like "nothing there". */
export default function LoadFailure({ text, detail, onRetry }: { text: string; detail?: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex min-h-[var(--row-h)] flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2 text-sm">
      <div className="min-w-0">
        <p className="text-[var(--color-text-primary)]">{text}</p>
        {detail && <p className="text-[var(--color-text-secondary)]">{detail}</p>}
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>
    </div>
  );
}
