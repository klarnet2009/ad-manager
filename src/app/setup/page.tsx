'use client';

/**
 * First-time setup: the Active Directory connection and the local
 * administrator, in three steps.
 *
 *   1. Directory connection. A verified connection is required to continue.
 *   2. Local administrator, for when AD does not answer.
 *   3. Review and save. Secrets are not shown again.
 */

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Card, CardFooter, Input, PasswordRequirements, Switch } from '@/components/ui';
import { LOCAL_ADMIN_MIN_LENGTH, setupFormSchema, type SetupFormData } from '@/lib/utils/input-validator';

const STEPS = [
  { id: 'connection', title: 'Directory connection', hint: 'Where the domain controller is, and the account AD Manager uses.' },
  { id: 'local-admin', title: 'Local administrator', hint: 'One account outside AD. It can sign in when AD does not answer.' },
  { id: 'review', title: 'Review and save', hint: 'Check the settings before they are written to the server.' },
] as const;

type StepIndex = 0 | 1 | 2;

const CONNECTION_FIELDS = ['domain', 'server', 'username', 'password', 'useSSL', 'setupToken'] as const;
const LOCAL_ADMIN_FIELDS = ['localAdminUsername', 'localAdminPassword', 'localAdminConfirm'] as const;

// The API refuses ldap:// in production, so the wizard does not offer it there.
const LDAPS_REQUIRED = process.env.NODE_ENV === 'production';

const NO_ANSWER = 'The AD Manager server did not answer. Check that it is running, then try again.';

export default function SetupPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isReconfigure = searchParams.get('reconfigure') === '1';

  const [step, setStep] = useState<StepIndex>(0);
  // The button that is working. Progress is shown there.
  const [pending, setPending] = useState<'test' | 'continue' | 'save' | null>(null);
  const [connection, setConnection] = useState<{ verified: boolean; error?: string; signInGroups?: string[] } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [finished, setFinished] = useState<{ restartRequired: boolean } | null>(null);
  const [verifyCertificate, setVerifyCertificate] = useState(true);

  const headingRef = useRef<HTMLHeadingElement | null>(null);
  // Changes with every edit, so that a slow test cannot approve values it did not test.
  const connectionVersion = useRef(0);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    watch,
    trigger,
    setError,
    formState: { errors },
  } = useForm<SetupFormData>({
    resolver: zodResolver(setupFormSchema),
    mode: 'onTouched',
    defaultValues: {
      domain: '',
      server: '',
      username: '',
      password: '',
      useSSL: true,
      setupToken: '',
      localAdminUsername: 'admin',
      localAdminPassword: '',
      localAdminConfirm: '',
    },
  });

  const [domain, server, username, password, useSSL] = watch(['domain', 'server', 'username', 'password', 'useSSL']);
  const localAdminPassword = watch('localAdminPassword');

  // Editing a connection field invalidates the earlier test.
  useEffect(() => {
    connectionVersion.current += 1;
    setConnection(null);
  }, [domain, server, username, password, useSSL, verifyCertificate]);

  // The heading takes the focus when the content changes, so a screen reader reads the new step.
  const shownContent = finished ? 'finished' : step;
  const previousContent = useRef(shownContent);
  useEffect(() => {
    if (previousContent.current === shownContent) return;
    previousContent.current = shownContent;
    headingRef.current?.focus();
  }, [shownContent]);

  const rejectToken = (message: unknown) => {
    setStep(0);
    setError('setupToken', { message: typeof message === 'string' ? message : 'The setup token was rejected.' });
  };

  const testConnection = async (button: 'test' | 'continue'): Promise<boolean> => {
    if (!(await trigger([...CONNECTION_FIELDS], { shouldFocus: true }))) return false;
    const version = connectionVersion.current;
    setPending(button);
    setConnection(null);
    try {
      const v = getValues();
      // Pre-auth flow: setup runs before any session exists.
      // eslint-disable-next-line no-restricted-syntax
      const response = await fetch('/api/setup/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: v.domain,
          server: v.server,
          username: v.username,
          password: v.password,
          useSSL: v.useSSL,
          verifyCertificate,
          setupToken: v.setupToken,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (version !== connectionVersion.current) return false;

      if (data.success) {
        setConnection({ verified: true, signInGroups: data.signInGroups });
        return true;
      }
      if (response.status === 401) {
        rejectToken(data.error);
        return false;
      }
      setConnection({
        verified: false,
        error: data.error || `The server answered with status ${response.status}. Its log holds the reason.`,
      });
      return false;
    } catch {
      if (version === connectionVersion.current) setConnection({ verified: false, error: NO_ANSWER });
      return false;
    } finally {
      setPending(null);
    }
  };

  const save = async (data: SetupFormData) => {
    setPending('save');
    setSaveError(null);
    try {
      // The API schema is strict, and localAdminConfirm is a UI-only field.
      const { localAdminConfirm: _confirm, ...payload } = data;
      void _confirm;
      // Pre-auth flow: setup runs before any session exists.
      // eslint-disable-next-line no-restricted-syntax
      const response = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, verifyCertificate, publicUrl: window.location.origin }),
      });
      const result = await response.json().catch(() => ({}));

      if (response.status === 401) {
        rejectToken(result.error);
      } else if (!response.ok) {
        setSaveError(result.error || `The server answered with status ${response.status}. Its log holds the reason.`);
      } else {
        setFinished({ restartRequired: Boolean(result.restartRequired) });
      }
    } catch {
      setSaveError(NO_ANSWER);
    } finally {
      setPending(null);
    }
  };

  // Enter works on every step, because each one has a submit button.
  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (step === 0) {
      if (connection?.verified || (await testConnection('continue'))) setStep(1);
    } else if (step === 1) {
      if (await trigger([...LOCAL_ADMIN_FIELDS], { shouldFocus: true })) {
        setSaveError(null);
        setStep(2);
      }
    } else {
      // A field of an earlier step is not on screen, so go to the step that has the error.
      await handleSubmit(save, (invalid) => setStep(LOCAL_ADMIN_FIELDS.some((name) => invalid[name]) ? 1 : 0))();
    }
  };

  if (finished) {
    return (
      <Shell>
        <Card padding="lg">
          <h1 ref={headingRef} tabIndex={-1} className="outline-none text-xl font-semibold text-[var(--color-text-primary)]">
            {finished.restartRequired ? 'Saved. Restart the server to finish' : 'AD Manager is ready'}
          </h1>
          <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
            {finished.restartRequired
              ? 'Restart the AD Manager server, so that every connection uses the new settings.'
              : 'The directory is connected and the local administrator exists.'}
          </p>
          {!finished.restartRequired && (
            <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
              Sign in with an AD account that is a direct member of {formatGroups(connection?.signInGroups)}. Use the local
              administrator only when AD does not answer.
            </p>
          )}
          <Button className="mt-5" onClick={() => router.push('/login')}>
            Go to sign-in
          </Button>
        </Card>
      </Shell>
    );
  }

  const review = getValues();

  return (
    <Shell>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">Set up AD Manager</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Connect your domain, then create a local administrator.
        </p>
      </header>

      <nav aria-label="Setup progress" className="mb-3">
        <ol className="flex gap-x-6 text-sm">
          {STEPS.map((s, i) => (
            <li
              key={s.id}
              aria-current={i === step ? 'step' : undefined}
              className={`flex items-center gap-2 ${i === step ? 'font-semibold text-[var(--color-text-primary)]' : 'text-[var(--color-text-secondary)]'}`}
            >
              <span
                className={`flex h-6 w-6 flex-none items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                  i === step
                    ? 'bg-[var(--color-primary-600)] text-white'
                    : 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)]'
                }`}
              >
                {i < step ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
              </span>
              {/* On a phone only the current step has room for its name. */}
              <span className={i === step ? undefined : 'max-sm:sr-only'}>
                {s.title}
                {i < step && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          ))}
        </ol>
      </nav>

      <Card padding="none">
        <form onSubmit={onSubmit} noValidate>
          <div className="space-y-6 p-4 sm:p-6">
            {isReconfigure && step === 0 && (
              <Alert
                variant="warning"
                title="This replaces the current settings"
                description="Set SETUP_TOKEN in the server environment first, and enter it below. Saving replaces the local administrator account, and the server must be restarted afterwards."
              />
            )}

            <div className="text-sm text-[var(--color-text-secondary)]">
              {/* The step list above shows the same name. */}
              <h2 ref={headingRef} tabIndex={-1} className="sr-only">
                {STEPS[step].title}
              </h2>
              <p>{STEPS[step].hint}</p>
            </div>

            {step === 0 && (
              <>
                <Input
                  id="setup-token"
                  label="Setup token"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  error={errors.setupToken?.message}
                  helperText={
                    LDAPS_REQUIRED
                      ? 'Printed in the server log at startup. With Docker: docker compose logs ad-manager. If SETUP_TOKEN is set in the server environment, enter that value.'
                      : 'Leave it blank in development, unless SETUP_TOKEN is set.'
                  }
                  {...register('setupToken')}
                />

                <Group title="Domain controller">
                  <Input
                    id="setup-domain"
                    label="Domain name"
                    placeholder="corp.example.com"
                    aria-required="true"
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    error={errors.domain?.message}
                    helperText="The full DNS name of the domain, not the short name."
                    {...register('domain')}
                  />
                  <Input
                    id="setup-server"
                    label="Server"
                    placeholder="dc1.corp.example.com"
                    aria-required="true"
                    autoComplete="off"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoCorrect="off"
                    error={errors.server?.message}
                    helperText={`The full host name, as in its certificate. Add ":port" when the port is not ${useSSL ? 636 : 389}.`}
                    {...register('server')}
                  />
                  <Switch
                    id="setup-useSSL"
                    label="Use secure connection (LDAPS)"
                    description={LDAPS_REQUIRED ? 'Required in production.' : 'Required in production. Turn off only for local development.'}
                    checked={useSSL}
                    disabled={LDAPS_REQUIRED}
                    onChange={(e) => setValue('useSSL', e.target.checked, { shouldDirty: true })}
                  />
                  {useSSL && (
                    <Switch
                      id="setup-verify-certificate"
                      label="Verify the server certificate"
                      description="For a private CA, add its certificate to the server with NODE_EXTRA_CA_CERTS."
                      checked={verifyCertificate}
                      onChange={(e) => setVerifyCertificate(e.target.checked)}
                    />
                  )}
                  {useSSL && !verifyCertificate && (
                    <Alert
                      variant="warning"
                      title="The server's identity will not be checked"
                      description="Anyone on the network path can pose as the domain controller and capture the bind password and every password entered at sign-in."
                    />
                  )}
                </Group>

                <Group
                  title="Bind account"
                  hint="AD Manager reads and changes the directory as this account. It needs the rights for the changes your team will make. Use a separate account with delegated rights, not a Domain Admin."
                >
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      id="setup-username"
                      label="Username"
                      placeholder="svc-admanager"
                      aria-required="true"
                      autoComplete="username"
                      spellCheck={false}
                      autoCapitalize="none"
                      autoCorrect="off"
                      error={errors.username?.message}
                      helperText="Without the domain."
                      {...register('username')}
                    />
                    <Input
                      id="setup-password"
                      label="Password"
                      type="password"
                      aria-required="true"
                      autoComplete="current-password"
                      spellCheck={false}
                      autoCapitalize="none"
                      autoCorrect="off"
                      error={errors.password?.message}
                      helperText="Stored in the server's data directory. Not shown again."
                      {...register('password')}
                    />
                  </div>
                </Group>
              </>
            )}

            {step === 1 && (
              <>
                <Input
                  id="setup-local-username"
                  label="Username"
                  aria-required="true"
                  autoComplete="username"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  error={errors.localAdminUsername?.message}
                  helperText="It signs in on the normal page when AD does not answer, or when AD has no account with this name."
                  {...register('localAdminUsername')}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    id="setup-local-password"
                    label="Password"
                    type="password"
                    aria-required="true"
                    autoComplete="new-password"
                    error={errors.localAdminPassword?.message}
                    {...register('localAdminPassword')}
                  />
                  <Input
                    id="setup-local-confirm"
                    label="Confirm password"
                    type="password"
                    aria-required="true"
                    autoComplete="new-password"
                    error={errors.localAdminConfirm?.message}
                    {...register('localAdminConfirm')}
                  />
                </div>
                <PasswordRequirements password={localAdminPassword ?? ''} minLength={LOCAL_ADMIN_MIN_LENGTH} />
                <p className="text-sm text-[var(--color-text-secondary)]">
                  This is the only local account: saving replaces an earlier one. Only the hash of the password is stored.
                </p>
              </>
            )}

            {step === 2 && (
              <>
                <dl className="divide-y divide-[var(--color-border-primary)] text-sm">
                  <ReviewRow label="Domain">{review.domain}</ReviewRow>
                  <ReviewRow label="Server">{(review.useSSL ? 'ldaps://' : 'ldap://') + review.server}</ReviewRow>
                  {review.useSSL && (
                    <ReviewRow label="Server certificate">{verifyCertificate ? 'Verified' : 'Not verified'}</ReviewRow>
                  )}
                  <ReviewRow label="Bind account">{`${review.username}@${review.domain}`}</ReviewRow>
                  <ReviewRow label="Local administrator">{review.localAdminUsername.toLowerCase()}</ReviewRow>
                  <ReviewRow label="Who can sign in">Direct members of {formatGroups(connection?.signInGroups)}</ReviewRow>
                  <ReviewRow label="Public address">{window.location.origin}</ReviewRow>
                </dl>
                <p className="text-sm text-[var(--color-text-secondary)]">
                  To let other groups in, set ALLOWED_LOGIN_GROUPS and OPERATOR_GROUPS in the server environment, by SID or
                  full DN. You can do that later.
                </p>
                {LDAPS_REQUIRED && window.location.hostname === 'localhost' ? (
                  <Alert
                    variant="warning"
                    title="You opened this page at localhost"
                    description="Passkeys will work only at this address. If your team uses another address, open this page there before you save."
                  />
                ) : (
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    Passkeys work only at the public address above. If your team opens AD Manager at another address, open
                    this page there before you save.
                  </p>
                )}
              </>
            )}

            {/* Results appear directly above the buttons that caused them. */}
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
          </div>

          <CardFooter className="flex-wrap gap-3 px-4 py-4 sm:px-6">
            {step === 0 ? (
              <Button
                variant="outline"
                onClick={() => testConnection('test')}
                isLoading={pending === 'test'}
                disabled={pending !== null}
              >
                Test connection
              </Button>
            ) : (
              <Button
                variant="outline"
                className="me-auto"
                onClick={() => setStep((step - 1) as StepIndex)}
                disabled={pending !== null}
              >
                Back
              </Button>
            )}
            <Button
              type="submit"
              isLoading={pending === 'continue' || pending === 'save'}
              disabled={pending !== null}
            >
              {step === 2 ? 'Save settings' : 'Continue'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh justify-center px-4 py-8 sm:py-16">
      {/* The global SkipLink targets #main-content. */}
      <main id="main-content" className="w-full max-w-2xl">
        {children}
      </main>
    </div>
  );
}

function formatGroups(groups: string[] | undefined): string {
  return groups?.length ? groups.join(' or ') : 'a group in ALLOWED_LOGIN_GROUPS';
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-[var(--color-border-primary)] pt-5">
      <legend className="sr-only">{title}</legend>
      <p aria-hidden="true" className="text-sm font-semibold text-[var(--color-text-primary)]">
        {title}
      </p>
      {hint && <p className="mt-0.5 text-sm text-[var(--color-text-secondary)]">{hint}</p>}
      <div className="mt-4 grid gap-4">{children}</div>
    </fieldset>
  );
}

function ReviewRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5">
      <dt className="text-[var(--color-text-secondary)]">{label}</dt>
      <dd className="min-w-0 break-all font-medium text-[var(--color-text-primary)]">{children}</dd>
    </div>
  );
}
