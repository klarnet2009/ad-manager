'use client';

/**
 * First-time setup: the Active Directory connection and the local administrator,
 * in three steps. `useSetup` holds the state and the checks.
 */

import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check } from 'lucide-react';
import { clsx } from 'clsx';
import EntryFrame from '@/components/layout/EntryFrame';
import { Alert, Button } from '@/components/ui';
import ConnectionStep from './ConnectionStep';
import LocalAdminStep from './LocalAdminStep';
import ReviewStep from './ReviewStep';
import SetupFinished from './SetupFinished';
import SetupFrame from './SetupFrame';
import { NO_ANSWER, useSetup, type StepIndex } from './useSetup';

const STEPS = [
  { title: 'Directory connection', hint: 'Where the domain controller is, and the account AD Manager uses.' },
  { title: 'Local administrator', hint: 'One account outside AD. It can sign in when AD does not answer.' },
  { title: 'Review and save', hint: 'Check the settings before they are written to the server.' },
] as const;

export default function SetupPage() {
  const isReconfigure = useSearchParams().get('reconfigure') === '1';
  const setup = useSetup();
  const { step, pending, connection, saveError, finished } = setup;
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The heading takes the focus when the content changes, so a screen reader reads the new step.
  const shownContent = finished ? 'finished' : step;
  const previousContent = useRef(shownContent);
  useEffect(() => {
    if (previousContent.current === shownContent) return;
    previousContent.current = shownContent;
    headingRef.current?.focus();
  }, [shownContent]);

  const result = useRef<HTMLDivElement>(null);
  // On a phone the buttons do not stick, and a result would push them out of the window.
  useEffect(() => {
    if (connection || saveError) result.current?.scrollIntoView?.({ block: 'nearest' });
  }, [connection, saveError]);

  if (finished) {
    return (
      <EntryFrame>
        <SetupFinished
          headingRef={headingRef}
          domain={setup.form.getValues('domain')}
          signInGroups={connection?.signInGroups}
          restartRequired={finished.restartRequired}
        />
      </EntryFrame>
    );
  }

  return (
    <SetupFrame steps={<StepList current={step} />}>
      <p className="mb-1 text-xs text-[var(--color-text-tertiary)] tabular-nums xl:hidden">Setup, step {step + 1} of {STEPS.length}</p>
      <h1 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-[var(--color-text-primary)] outline-none">
        {STEPS[step].title}
      </h1>
      <p className="mt-1 text-sm text-pretty text-[var(--color-text-secondary)]">{STEPS[step].hint}</p>

      <form onSubmit={setup.onSubmit} className="mt-6 space-y-6 md:[&_input]:scroll-mb-60" noValidate>
        {step === 0 && <ConnectionStep setup={setup} isReconfigure={isReconfigure} />}
        {step === 1 && <LocalAdminStep setup={setup} />}
        {step === 2 && <ReviewStep setup={setup} />}

        {/* Results appear directly above the buttons that caused them, and both stay in view. */}
        <div ref={result} className="space-y-4 border-t border-[var(--color-border-primary)] bg-[var(--color-bg-primary)] py-4 md:sticky md:bottom-0">
          {step === 0 && connection && (
            <Alert
              variant={connection.verified ? 'success' : 'error'}
              title={connection.verified ? 'Connection verified' : 'Connection failed'}
              description={connection.verified ? 'The domain controller accepted the bind account, and the domain can be read.' : connection.error}
            />
          )}
          {step === 2 && saveError && (
            <Alert variant="error" title={saveError === NO_ANSWER ? 'No answer from the server' : 'The settings were not saved'} description={saveError} />
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {step === 0 ? (
              <Button variant="outline" size="lg" onClick={setup.testConnection} isLoading={pending === 'test'} disabled={pending !== null}>
                Test connection
              </Button>
            ) : (
              <Button variant="outline" size="lg" className="me-auto" onClick={setup.goBack} disabled={pending !== null}>
                Back
              </Button>
            )}
            <Button type="submit" size="lg" isLoading={pending === 'continue' || pending === 'save'} disabled={pending !== null}>
              {step === 2 ? 'Save settings' : 'Continue'}
            </Button>
          </div>
        </div>
      </form>
    </SetupFrame>
  );
}

/** In the place of the navigation, and in its look. The step itself says its number too, for narrow windows. */
function StepList({ current }: { current: StepIndex }) {
  return (
    <nav aria-label="Setup progress">
      <p className="mb-1 px-2 text-xs font-medium text-[var(--color-text-tertiary)]">Setup</p>
      <ol className="space-y-px">
        {STEPS.map(({ title }, index) => (
          <li
            key={title}
            aria-current={index === current ? 'step' : undefined}
            className={clsx(
              'flex h-[1.875rem] items-center gap-2.5 rounded-[var(--radius-sm)] px-2 text-sm font-medium',
              index === current ? 'bg-[var(--color-nav-active)] text-[var(--color-text-primary)]' : 'text-[var(--color-text-secondary)]'
            )}
          >
            <span
              aria-hidden="true"
              className={clsx(
                'flex size-4 shrink-0 items-center justify-center text-xs tabular-nums',
                index === current ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-tertiary)]'
              )}
            >
              {index < current ? <Check className="size-4" /> : index + 1}
            </span>
            <span className="truncate">
              {title}
              {index < current && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
