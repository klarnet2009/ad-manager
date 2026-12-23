'use client';

import { startTransition, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { Alert, Button, Input } from '@/components/ui';
import { offerPasskeys, PasskeyCancelled, promotePasskey, signInWithPasskey } from './passkeys';
import { errorText, postJson, readJson } from './requests';
import { safeRedirect } from './safe-redirect';
import { useLockout } from './useLockout';
import { usernameProblem } from './username';

const noSubscription = () => () => {};
const CLOCK = new Intl.DateTimeFormat('en-GB', { timeStyle: 'medium' });
const WRONG = 'Check your username and password, then try again.';

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const target = safeRedirect(params.get('redirect'));
  // The browser already knows the address, so it tells nothing about the directory.
  const host = useSyncExternalStore(noSubscription, () => window.location.host, () => '');
  const hasPasskeys = useSyncExternalStore(noSubscription, () => 'PublicKeyCredential' in window, () => true);

  const [form, setForm] = useState({ username: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [error, setError] = useState<{ text: string; refused?: boolean } | null>(null);
  // Which button is working.
  const [pending, setPending] = useState<'password' | 'passkey' | null>(null);
  const lockout = useLockout();
  const passwordRef = useRef<HTMLInputElement>(null);
  const passkeyRef = useRef<HTMLButtonElement>(null);

  // One transition: the button keeps its progress until the next page is there.
  const openTarget = () =>
    startTransition(() => {
      router.push(target);
      setPending(null);
    });

  useEffect(() => {
    const abort = new AbortController();
    offerPasskeys(abort.signal).then(
      (isSignedIn) => {
        if (isSignedIn) router.push(target);
      },
      (reason: Error) => setError({ text: reason.message })
    );
    return () => abort.abort();
  }, [router, target]);

  const change = (field: 'username' | 'password', value: string) => {
    setForm((values) => ({ ...values, [field]: value }));
    setFieldErrors((errors) => ({ ...errors, [field]: field === 'username' ? usernameProblem(value) : undefined }));
  };

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    if (lockout.lock || pending) return;
    const problems = {
      username: form.username.trim() ? usernameProblem(form.username) : 'Enter your username',
      password: form.password ? undefined : 'Enter your password',
    };
    setFieldErrors(problems);
    if (problems.username || problems.password) {
      document.getElementById(problems.username ? 'login-username' : 'login-password')?.focus();
      return;
    }
    setError(null);
    setPending('password');
    try {
      const response = await postJson('/api/auth/login', form);
      const data = await readJson(response);
      if (response.ok) {
        void promotePasskey();
        openTarget();
        return;
      }
      if (response.status === 429) lockout.start(response, data.error);
      else if (data.error) setError({ text: data.error, refused: response.status === 401 });
      else if (response.status >= 500) setError({ text: `The server could not complete the sign-in (status ${response.status}). Try again in a minute.` });
      else setError({ text: WRONG });
    } catch (reason) {
      setError({ text: errorText(reason, WRONG) });
    }
    setPending(null);
    passwordRef.current?.focus();
    passwordRef.current?.select();
  };

  const startPasskey = async () => {
    if (lockout.lock || pending) return;
    setError(null);
    setPending('passkey');
    try {
      await signInWithPasskey();
      openTarget();
    } catch (reason) {
      setPending(null);
      if (reason instanceof PasskeyCancelled) passkeyRef.current?.focus();
      else setError({ text: errorText(reason, 'Passkey sign-in did not complete. Try again, or sign in with your password.') });
    }
  };

  return (
    <>
      <h1 className="text-xl font-semibold text-[var(--color-text-primary)]">Sign in to AD Manager</h1>
      {/* The height is kept free, because the server does not know the address. */}
      <p className="mt-1 min-h-5 text-sm break-words text-[var(--color-text-secondary)]">
        {params.get('ended') === '1' ? 'Your session ended. Sign in again to go on.' : host}
      </p>

      {/* post: a submit before hydration must not put the password in the URL. */}
      <form method="post" onSubmit={signIn} className="mt-6 space-y-4" noValidate>
        <Input
          id="login-username"
          name="username"
          label="Username"
          helperText="Your Windows username, without the domain"
          value={form.username}
          onChange={(e) => change('username', e.target.value)}
          error={fieldErrors.username}
          aria-required="true"
          spellCheck={false}
          autoCapitalize="none"
          autoFocus
          autoComplete="username webauthn"
          className="h-9"
        />
        <Input
          ref={passwordRef}
          id="login-password"
          name="password"
          label="Password"
          type="password"
          value={form.password}
          onChange={(e) => change('password', e.target.value)}
          error={fieldErrors.password}
          aria-required="true"
          autoComplete="current-password"
          className="h-9"
        />

        {/* Above the buttons and under the fields, so that no field moves. */}
        {lockout.lock ? (
          <Alert
            variant="error"
            title={lockout.lock.message}
            description={
              <>
                Try again at <time className="tabular-nums">{CLOCK.format(lockout.lock.until)}</time>
                {/* Hidden from screen readers: an alert that changes every second would be read every second. */}
                <span aria-hidden="true">, in <span className="tabular-nums">{lockout.left}</span></span>.
              </>
            }
          />
        ) : (
          error && (
            <Alert
              variant="error"
              title={error.text}
              description={error.refused && 'If they are correct, your account may not have access yet: it must be a direct member of an allowed group. Ask your AD Manager administrator.'}
            />
          )
        )}

        <div className="space-y-2 pt-1">
          <Button type="submit" size="lg" fullWidth isLoading={pending === 'password'} disabled={lockout.lock !== null || pending === 'passkey'}>
            Sign in
          </Button>
          {hasPasskeys && (
            <Button
              ref={passkeyRef}
              variant="outline"
              size="lg"
              fullWidth
              leftIcon={<KeyRound className="size-4" aria-hidden="true" />}
              onClick={startPasskey}
              isLoading={pending === 'passkey'}
              disabled={lockout.lock !== null || pending === 'password'}
            >
              Sign in with a passkey
            </Button>
          )}
        </div>
      </form>
    </>
  );
}
