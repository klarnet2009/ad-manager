import type { ReactNode } from 'react';

/** The head of a section: its name, one line about it, and at most one quiet button. */
export function SettingsSection({ title, description, action, children }: { title: string; description?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby="settings-section" className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <h2 id="settings-section" className="text-lg font-semibold text-[var(--color-text-primary)]">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-pretty text-[var(--color-text-secondary)]">{description}</p>}
        </div>
        {action}
      </div>
      <div className="mt-5 space-y-8">{children}</div>
    </section>
  );
}

/** A group inside a section. */
export function SettingsGroup({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">{title}</h3>
      {description && <p className="mt-0.5 text-sm text-pretty text-[var(--color-text-secondary)]">{description}</p>}
      <div className="mt-3">{children}</div>
    </div>
  );
}
