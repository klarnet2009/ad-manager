'use client';

import { startTransition, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fingerprint, Shield } from 'lucide-react';
import { Alert, Button, Card, Input } from '@/components/ui';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { safeRedirect } from './safe-redirect';

// Passkeys have their own limit, so the password form stays usable.
const PASSKEY_LIMIT = 'Too many passkey attempts. Wait a minute, or sign in with your password.';
const UNREACHABLE = 'The server did not answer. Check your connection and try again.';

const noSubscription = () => () => {};
const currentHost = () => window.location.host;
const noHost = () => '';

/** `fetch` reports a lost connection as a TypeError, whose text means nothing to a person. */
function errorText(error: unknown, fallback: string): string {
  if (error instanceof TypeError) return UNREACHABLE;
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The server will never accept this passkey again, so the device can stop offering it. */
const isUnusablePasskey = (response: Response, data: { code?: string }) =>
  response.status === 404 || data.code === 'passkey_outdated';

// Best-effort Signal API helper. The Signal APIs are Chromium-only and
// type defs are not yet in lib.dom — cast to any. Failures are non-fatal.
function signalUnknownCredential(credentialId: string) {
  try {
    const PKC = PublicKeyCredential as any;
    if (typeof PKC?.signalUnknownCredential === 'function') {
      PKC.signalUnknownCredential({
        rpId: location.hostname,
        credentialId,
      }).catch(() => {});
    }
  } catch {
    /* silent */
  }
}

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  // The browser already knows the address, so it tells nothing about the directory.
  const host = useSyncExternalStore(noSubscription, currentHost, noHost);
  // Which button is working.
  const [pending, setPending] = useState<'password' | 'passkey' | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});
  const [formData, setFormData] = useState({ username: '', password: '' });

  // Persistent rate-limit lockout state.
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockoutMessage, setLockoutMessage] = useState<string>('');
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  // Inline form error, shown above the form.
  const [formError, setFormError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);

  // Passkey availability: hide the passkey button gracefully when WebAuthn is
  // unavailable. Default true → SSR renders the button; effect below disables
  // it if the runtime can't support it.
  const [passkeySupported, setPasskeySupported] = useState<boolean>(true);

  const target = safeRedirect(params.get('redirect'));

  // One transition: the button keeps its progress until the next page is there.
  const openTarget = () =>
    startTransition(() => {
      router.push(target);
      setPending(null);
    });

  useEffect(() => {
    if (typeof window === 'undefined') {
      setPasskeySupported(false);
      return;
    }
    setPasskeySupported('PublicKeyCredential' in window);
  }, []);

  useEffect(() => {
    if (lockedUntil === null) return;
    setNowTs(Date.now());
    const id = setInterval(() => {
      const now = Date.now();
      setNowTs(now);
      if (now >= lockedUntil) {
        setLockedUntil(null);
        setLockoutMessage('');
        clearInterval(id);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [lockedUntil]);

  const isLocked = lockedUntil !== null && nowTs < lockedUntil;
  const remainingSec = isLocked ? Math.ceil((lockedUntil! - nowTs) / 1000) : 0;
  const remainingLabel = isLocked
    ? `${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(remainingSec % 60).padStart(2, '0')}`
    : '';

  const handleRateLimit = (response: Response, data: any) => {
    const retryAfterSec = parseInt(response.headers.get('Retry-After') || '60', 10);
    setLockedUntil(Date.now() + retryAfterSec * 1000);
    setLockoutMessage(data?.error || 'Too many attempts. Please wait before trying again.');
  };

  // Move focus to the inline error region whenever a new error is set.
  useEffect(() => {
    if (formError && errorRef.current) {
      errorRef.current.focus();
    }
  }, [formError]);

  // After a successful password login, opportunistically try to register
  // a passkey via the platform's "conditional create" mediation.
  const tryConditionalCreatePromotion = async () => {
    try {
      const PKC = PublicKeyCredential as any;
      if (typeof PKC?.parseCreationOptionsFromJSON !== 'function') return;
      const caps = await PKC?.getClientCapabilities?.();
      if (!caps?.conditionalCreate) return;

      const optsRes = await csrfFetch('/api/auth/webauthn/register/options?promotion=1', {
        method: 'POST',
      });
      if (!optsRes.ok) return;
      const optsJson = await optsRes.json();
      const options = optsJson.options ?? optsJson;
      if (!options) return;
      const publicKey = PKC.parseCreationOptionsFromJSON(options);
      (navigator.credentials.create as any)({
        publicKey,
        mediation: 'conditional',
      })
        .then((cred: Credential | null) => {
          if (!cred) return;
          const attResp = (cred as PublicKeyCredential).toJSON();
          csrfFetch('/api/auth/webauthn/register/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(attResp),
          }).catch(() => {});
        })
        .catch(() => {
          /* silent */
        });
    } catch {
      /* silent */
    }
  };

  // Conditional UI passkey autofill.
  useEffect(() => {
    if (typeof window === 'undefined' || !('PublicKeyCredential' in window)) return;
    const PKC = PublicKeyCredential as any;
    if (typeof PKC.parseRequestOptionsFromJSON !== 'function') return;

    const abort = new AbortController();
    (async () => {
      try {
        try {
          const caps = await PKC?.getClientCapabilities?.();
          if (caps && caps.conditionalGet === false) return;
        } catch {
          /* ignore */
        }

        // Pre-auth flow: csrfFetch can't be used before a session exists.
        // eslint-disable-next-line no-restricted-syntax
        const optsRes = await fetch('/api/auth/webauthn/authenticate/options', {
          method: 'POST',
        });
        if (!optsRes.ok) return;
        const { options, sessionId } = await optsRes.json();
        if (!options || !sessionId) return;

        const publicKey = PKC.parseRequestOptionsFromJSON(options);
        const cred = (await navigator.credentials.get({
          publicKey,
          signal: abort.signal,
          mediation: 'conditional',
        })) as PublicKeyCredential | null;
        if (!cred) return;

        const asseResp = cred.toJSON();
        // Pre-auth flow: csrfFetch can't be used before a session exists.
        // eslint-disable-next-line no-restricted-syntax
        const verifyRes = await fetch('/api/auth/webauthn/authenticate/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ response: asseResp, sessionId }),
        });

        if (verifyRes.ok) {
          const data = await verifyRes.json().catch(() => ({}));
          if (data?.verified) {
            router.push(target);
          }
        } else {
          const data = await verifyRes.json().catch(() => ({}));
          if (isUnusablePasskey(verifyRes, data)) signalUnknownCredential(asseResp.id);
          if (verifyRes.status === 401 && data.error) setFormError(data.error);
        }
      } catch (e: any) {
        if (e?.name !== 'AbortError') {
          /* silent — conditional UI failures are normal */
        }
      }
    })();

    return () => abort.abort();
  }, [router, target]);

  const handlePasskeyLogin = async () => {
    if (isLocked || pending) return;
    setFormError(null);
    setPending('passkey');
    try {

      // Pre-auth flow: csrfFetch can't be used before a session exists.
      // eslint-disable-next-line no-restricted-syntax
      const optionsRes = await fetch('/api/auth/webauthn/authenticate/options', { method: 'POST' });
      if (optionsRes.status === 429) {
        throw new Error(PASSKEY_LIMIT);
      }
      if (!optionsRes.ok) throw new Error('Unable to start passkey sign-in. Try again, or sign in with your password.');

      const { options, sessionId } = await optionsRes.json();
      if (!options || !sessionId) {
        throw new Error('Invalid passkey configuration received');
      }

      const PKC = PublicKeyCredential as any;
      if (typeof PKC.parseRequestOptionsFromJSON !== 'function') {
        throw new Error('This browser does not support the required WebAuthn APIs.');
      }
      let asseResp: any;
      try {
        const publicKey = PKC.parseRequestOptionsFromJSON(options);
        const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
        if (!cred) throw new Error('User cancelled passkey authentication');
        asseResp = cred.toJSON();
      } catch (err: any) {
        if (err?.name === 'NotAllowedError') {
          throw new Error('Passkey sign-in was cancelled.');
        }
        throw err;
      }

      // Pre-auth flow: csrfFetch can't be used before a session exists.
      // eslint-disable-next-line no-restricted-syntax
      const verifyRes = await fetch('/api/auth/webauthn/authenticate/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: asseResp, sessionId }),
      });

      const data = await verifyRes.json().catch(() => ({}));

      if (verifyRes.status === 429) throw new Error(PASSKEY_LIMIT);

      if (verifyRes.ok && data.verified) {
        openTarget();
      } else {
        if (isUnusablePasskey(verifyRes, data) && asseResp?.id) {
          signalUnknownCredential(asseResp.id);
        }
        throw new Error(data.error || 'This passkey was not recognized. Try another passkey, or sign in with your password.');
      }
    } catch (err: any) {
      setFormError(errorText(err, 'Passkey sign-in did not complete. Try again, or sign in with your password.'));
      setPending(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked || pending) return;
    const missing = {
      username: formData.username.trim() ? undefined : 'Enter your username',
      password: formData.password ? undefined : 'Enter your password',
    };
    setFieldErrors(missing);
    if (missing.username || missing.password) {
      document.getElementById(missing.username ? 'login-username' : 'login-password')?.focus();
      return;
    }
    setFormError(null);
    setPending('password');

    try {
      // Pre-auth flow: csrfFetch can't be used before a session exists.
      // eslint-disable-next-line no-restricted-syntax
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      const data = await response.json().catch(() => ({}));

      if (response.status === 429) {
        handleRateLimit(response, data);
        setPending(null);
        return;
      }

      if (!response.ok) {
        throw new Error(
          data.error ||
            (response.status >= 500
              ? `The server could not complete the sign-in (status ${response.status}). Try again in a minute.`
              : 'Check your username and password, then try again.')
        );
      }

      tryConditionalCreatePromotion();
      openTarget();
    } catch (error) {
      setFormError(errorText(error, 'Check your username and password, then try again.'));
      setPending(null);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
    setFieldErrors((errors) => ({ ...errors, [e.target.name]: undefined }));
  };

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <main id="main-content" className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div
            className="mx-auto mb-4 flex h-10 w-10 items-center justify-center rounded-[var(--radius-lg)] bg-[var(--color-primary-600)]"
            aria-hidden="true"
          >
            <Shield className="h-5 w-5 text-white" />
          </div>
          <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">Sign in to AD Manager</h1>
          {/* The height is kept free, because the server does not know the address. */}
          <p className="mt-1 min-h-5 break-all text-sm text-[var(--color-text-secondary)]">{host}</p>
        </div>

        <Card padding="lg">
          {/* Inline error region — focused on error via ref, role=alert via Alert */}
          {(formError || isLocked) && (
            <div ref={errorRef} tabIndex={-1} className="mb-4 outline-none">
              {isLocked ? (
                <Alert
                  variant="error"
                  title={lockoutMessage || 'Too many attempts.'}
                  description={
                    <>
                      Try again at{' '}
                      <time className="tabular-nums">
                        {new Date(lockedUntil!).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </time>
                      {/* Hidden from screen readers: an alert that changes every second would be read every second. */}
                      <span aria-hidden="true">
                        {' '}(<span className="tabular-nums">{remainingLabel}</span> left)
                      </span>
                    </>
                  }
                />
              ) : (
                <Alert variant="error" title="Sign-in failed" description={formError} />
              )}
            </div>
          )}

          {/* post: a submit before hydration must not put the password in the URL. */}
          <form method="post" onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Input
              id="login-username"
              name="username"
              label="Username"
              type="text"
              value={formData.username}
              onChange={handleChange}
              error={fieldErrors.username}
              aria-required="true"
              spellCheck={false}
              autoCapitalize="none"
              autoFocus
              autoComplete="username webauthn"
              inputMode="text"
            />

            <Input
              id="login-password"
              name="password"
              label="Password"
              type="password"
              value={formData.password}
              onChange={handleChange}
              error={fieldErrors.password}
              aria-required="true"
              autoComplete="current-password"
            />

            <Button
              type="submit"
              variant="primary"
              fullWidth
              isLoading={pending === 'password'}
              disabled={isLocked || pending === 'passkey'}
            >
              Sign in
            </Button>
          </form>

          {passkeySupported && (
            <Button
              type="button"
              variant="outline"
              fullWidth
              className="mt-3"
              leftIcon={<Fingerprint className="h-4 w-4" aria-hidden="true" />}
              onClick={handlePasskeyLogin}
              isLoading={pending === 'passkey'}
              disabled={isLocked || pending === 'password'}
            >
              Sign in with a passkey
            </Button>
          )}
        </Card>
      </main>
    </div>
  );
}
