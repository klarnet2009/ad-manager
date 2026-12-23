import type { ReactNode } from 'react';

/** A page that has nothing to show: what happened, what to do, and the id for the server log. */
export default function PageMessage({ title, children, actions, errorId }: { title: string; children: ReactNode; actions?: ReactNode; errorId?: string }) {
  return (
    <>
      <h1 className="text-xl font-semibold text-balance text-[var(--color-text-primary)]">{title}</h1>
      <p className="mt-1.5 text-sm text-pretty text-[var(--color-text-secondary)]">{children}</p>
      {actions && <div className="mt-5 flex flex-wrap items-center gap-2">{actions}</div>}
      {errorId && (
        <p className="mt-6 text-xs text-[var(--color-text-tertiary)]">
          Error ID <code className="font-mono select-all">{errorId}</code>
        </p>
      )}
    </>
  );
}
