import type { DirectoryState, DirectoryStatus } from './useDirectoryState';

const WORDS: Record<DirectoryStatus, (directory: string) => string> = {
  checking: () => 'Checking the directory…',
  reachable: (directory) => `${directory} is reachable`,
  unreachable: (directory) => `${directory} is not answering`,
  unknown: (directory) => `${directory} could not be checked`,
  stale: (directory) => `${directory} was not checked again`,
};
const DOTS: Record<DirectoryStatus, string> = {
  checking: 'bg-[var(--color-badge-neutral-dot)]',
  reachable: 'bg-[var(--color-badge-success-dot)]',
  unreachable: 'bg-[var(--color-badge-error-dot)]',
  unknown: 'bg-[var(--color-badge-neutral-dot)]',
  stale: 'bg-[var(--color-badge-neutral-dot)]',
};

const TIME = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' });

/** "example.test is reachable · Checked at 21:55", in one quiet line. */
export default function DirectoryStatusLine({ state: { status, domain, checkedAt } }: { state: DirectoryState }) {
  return (
    <div className="flex min-h-5 flex-wrap items-center gap-x-2 text-sm text-[var(--color-text-secondary)]">
      <span aria-hidden="true" className={`size-1.5 rounded-full ${DOTS[status]}`} />
      <span role="status">{WORDS[status](domain ?? 'The directory')}</span>
      {checkedAt && (
        <>
          <span aria-hidden="true" className="text-[var(--color-text-tertiary)]">·</span>
          <span className="text-[var(--color-text-tertiary)]">
            {status === 'stale' ? 'Last checked' : 'Checked'} at{' '}
            <time dateTime={checkedAt.toISOString()} className="tabular-nums">{TIME.format(checkedAt)}</time>
          </span>
        </>
      )}
    </div>
  );
}
