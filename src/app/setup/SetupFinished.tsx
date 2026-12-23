import type { ReactNode, Ref } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { CopyButton } from '@/components/ui';
import { buttonClasses } from '@/components/ui/classes';
import { formatGroups } from './SetupGroup';

const RESTART = 'docker compose restart ad-manager';

/** The end of the setup. It happens once, so the check mark may fade in. */
export default function SetupFinished({ domain, signInGroups, restartRequired, headingRef }: {
  domain: string;
  signInGroups: string[] | undefined;
  restartRequired: boolean;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  return (
    <>
      <span className="row-enter flex size-10 items-center justify-center rounded-full bg-[var(--color-badge-success-bg)] text-[var(--color-badge-success-text)]">
        <Check className="size-5" aria-hidden="true" />
      </span>
      <h1 ref={headingRef} tabIndex={-1} className="mt-4 text-xl font-semibold text-balance text-[var(--color-text-primary)] outline-none">
        {restartRequired ? 'Saved. Restart the server to finish' : 'AD Manager is ready'}
      </h1>
      {restartRequired ? (
        <>
          <Text>Every connection to {domain} uses the new settings after a restart. With Docker:</Text>
          <div className="mt-3 flex h-9 items-center justify-between gap-2 rounded-[var(--radius-md)] bg-[var(--color-bg-tertiary)] ps-3 pe-1.5">
            <code className="truncate font-mono text-xs text-[var(--color-text-primary)] select-all">{RESTART}</code>
            <CopyButton value={RESTART} label="Copy command" />
          </div>
        </>
      ) : (
        <Text>It is connected to {domain}, and the local administrator exists.</Text>
      )}
      <Text>
        Sign in with an AD account that is a direct member of {formatGroups(signInGroups)}. Use the local administrator only
        when AD does not answer.
      </Text>
      <Link href="/login" className={buttonClasses({ variant: restartRequired ? 'outline' : 'primary', size: 'lg', className: 'mt-6' })}>
        Go to sign-in
      </Link>
    </>
  );
}

const Text = ({ children }: { children: ReactNode }) => (
  <p className="mt-2 text-sm text-pretty text-[var(--color-text-secondary)]">{children}</p>
);
