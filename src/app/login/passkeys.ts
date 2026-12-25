/** Signing in with a passkey, and the offer to make one after a password. */

import { csrfFetch } from '@/lib/utils/csrf-client';
import { postJson, readJson } from './requests';

// Passkeys have their own limit, so the password form stays usable.
const PASSKEY_LIMIT = 'Too many passkey attempts. Wait a minute, or sign in with your password.';

// TypeScript does not know these static methods yet.
const webAuthn = () => (window as any).PublicKeyCredential;

/** The person closed the window of the browser. That is a decision, not a failure. */
export class PasskeyCancelled extends Error {}

/** Best effort: the device stops offering a passkey that the server will never accept again. */
function forgetPasskey(credentialId: string) {
  try {
    webAuthn()?.signalUnknownCredential?.({ rpId: location.hostname, credentialId })?.catch(() => {});
  } catch {
    /* only Chromium has it */
  }
}

const isUnusable = (response: Response, data: { code?: string }) => response.status === 404 || data.code === 'passkey_outdated';

async function verify(credential: PublicKeyCredential, sessionId: string) {
  const answer = (credential as any).toJSON();
  const response = await postJson('/api/auth/webauthn/authenticate/verify', { response: answer, sessionId });
  const data = await readJson(response);
  if (!response.ok && isUnusable(response, data) && answer?.id) forgetPasskey(answer.id);
  return { response, data };
}

/** Asks for a passkey and signs in. Rejects with a text for the person, or with `PasskeyCancelled`. */
export async function signInWithPasskey(): Promise<void> {
  const started = await postJson('/api/auth/webauthn/authenticate/options');
  if (started.status === 429) throw new Error(PASSKEY_LIMIT);
  if (!started.ok) throw new Error('Passkey sign-in could not be started. Try again, or sign in with your password.');
  const { options, sessionId } = await started.json();
  if (!options || !sessionId) throw new Error('The server sent an incomplete answer. Try again, or sign in with your password.');
  if (typeof webAuthn()?.parseRequestOptionsFromJSON !== 'function') {
    throw new Error('This browser does not support passkeys. Sign in with your password.');
  }

  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.get({ publicKey: webAuthn().parseRequestOptionsFromJSON(options) })) as PublicKeyCredential | null;
  } catch (error) {
    if ((error as Error)?.name === 'NotAllowedError') throw new PasskeyCancelled();
    throw error;
  }
  if (!credential) throw new PasskeyCancelled();

  const { response, data } = await verify(credential, sessionId);
  if (response.status === 429) throw new Error(PASSKEY_LIMIT);
  if (response.ok && data.verified) return;
  throw new Error(data.error || 'This passkey was not recognized. Try another passkey, or sign in with your password.');
}

/**
 * Offers the passkeys of this device in the username field. Resolves to true
 * after a sign-in and to false when nothing happened; rejects only when the
 * person chose a passkey and the server refused it.
 */
export async function offerPasskeys(signal: AbortSignal): Promise<boolean> {
  if (typeof webAuthn()?.parseRequestOptionsFromJSON !== 'function') return false;
  let chosen: { response: Response; data: any };
  try {
    const abilities = await webAuthn().getClientCapabilities?.().catch(() => null);
    if (abilities?.conditionalGet === false) return false;
    const started = await postJson('/api/auth/webauthn/authenticate/options');
    if (!started.ok) return false;
    const { options, sessionId } = await started.json();
    if (!options || !sessionId || signal.aborted) return false;
    const credential = await navigator.credentials.get({
      publicKey: webAuthn().parseRequestOptionsFromJSON(options),
      signal,
      mediation: 'conditional',
    });
    if (!credential) return false;
    chosen = await verify(credential as PublicKeyCredential, sessionId);
  } catch {
    // Nothing was chosen, or this device cannot do it.
    return false;
  }
  if (chosen.response.ok) return chosen.data?.verified === true;
  if (chosen.response.status === 401 && chosen.data.error) throw new Error(chosen.data.error);
  return false;
}

/** After a password, the browser may add a passkey for the next time by itself. Failures stay silent. */
export async function promotePasskey(): Promise<void> {
  try {
    if (typeof webAuthn()?.parseCreationOptionsFromJSON !== 'function') return;
    const abilities = await webAuthn().getClientCapabilities?.();
    if (!abilities?.conditionalCreate) return;
    const answer = await csrfFetch('/api/auth/webauthn/register/options?promotion=1', { method: 'POST' });
    if (!answer.ok) return;
    const data = await answer.json();
    const options = data.options ?? data;
    if (!options) return;
    const credential: any = await (navigator.credentials.create as any)({
      publicKey: webAuthn().parseCreationOptionsFromJSON(options),
      mediation: 'conditional',
    });
    if (!credential) return;
    await csrfFetch('/api/auth/webauthn/register/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credential.toJSON()),
    });
  } catch {
    /* signing in worked, and that is what counts */
  }
}
