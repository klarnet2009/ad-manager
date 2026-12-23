'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { setupFormSchema, type SetupFormData } from '@/lib/utils/input-validator';

export type StepIndex = 0 | 1 | 2;

const CONNECTION_FIELDS = ['domain', 'server', 'username', 'password', 'useSSL', 'setupToken'] as const;
const LOCAL_ADMIN_FIELDS = ['localAdminUsername', 'localAdminPassword', 'localAdminConfirm'] as const;

export const NO_ANSWER = 'The AD Manager server did not answer. Check that it is running, then try again.';

/**
 * State and requests of the wizard. A verified connection is required to leave
 * the first step. Secrets are not shown again.
 */
export function useSetup() {
  const [step, setStep] = useState<StepIndex>(0);
  // The button that is working. Progress is shown there.
  const [pending, setPending] = useState<'test' | 'continue' | 'save' | null>(null);
  const [connection, setConnection] = useState<{ verified: boolean; error?: string; signInGroups?: string[] } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [finished, setFinished] = useState<{ restartRequired: boolean } | null>(null);
  const [verifyCertificate, setVerifyCertificate] = useState(true);

  // Changes with every edit, so that a slow test cannot approve values it did not test.
  const connectionVersion = useRef(0);

  const form = useForm<SetupFormData>({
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

  const { handleSubmit, getValues, watch, trigger, setError } = form;
  const [domain, server, username, password, useSSL] = watch(['domain', 'server', 'username', 'password', 'useSSL']);

  // Editing a connection field invalidates the earlier test.
  useEffect(() => {
    connectionVersion.current += 1;
    setConnection(null);
  }, [domain, server, username, password, useSSL, verifyCertificate]);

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

  return {
    form,
    step,
    pending,
    connection,
    saveError,
    finished,
    verifyCertificate,
    setVerifyCertificate,
    testConnection: () => void testConnection('test'),
    goBack: () => setStep((step - 1) as StepIndex),
    onSubmit,
  };
}

export type Setup = ReturnType<typeof useSetup>;
