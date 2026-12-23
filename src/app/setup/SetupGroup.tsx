import type { ReactNode } from 'react';

/** Fields that belong together, with a heading and a line about them. */
export default function SetupGroup({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-[var(--color-border-primary)] pt-5">
      <legend className="sr-only">{title}</legend>
      <p aria-hidden="true" className="text-sm font-semibold text-[var(--color-text-primary)]">{title}</p>
      {hint && <p className="mt-0.5 text-sm text-pretty text-[var(--color-text-secondary)]">{hint}</p>}
      <div className="mt-4 grid gap-4">{children}</div>
    </fieldset>
  );
}

/** For names that no dictionary knows. */
export const PLAIN = { spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off', autoComplete: 'off' } as const;

// The API refuses ldap:// in production, so the wizard does not offer it there.
export const LDAPS_REQUIRED = process.env.NODE_ENV === 'production';

export const formatGroups = (groups: string[] | undefined) =>
  groups?.length ? groups.join(' or ') : 'a group in ALLOWED_LOGIN_GROUPS';
