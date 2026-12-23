'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './api';
import { queryKeys } from './keys';

export interface Passkey {
  id: string;
  deviceType: 'singleDevice' | 'multiDevice';
  createdAt: string;
  lastUsedAt: string | null;
  /** JSON list as text, or null. */
  transports: string | null;
  aaguid: string | null;
  /** The name that the person gave, or the one of the maker. */
  providerName: string | null;
  webAuthnUserId?: string;
  /** It no longer signs in, because the password was changed later. Null when the directory did not tell. */
  outdated?: boolean | null;
}

const passkeyUrl = (id: string) => `/api/auth/webauthn/passkeys/${encodeURIComponent(id)}`;

/** The passkeys of the signed-in person. */
export function usePasskeys() {
  return useQuery<Passkey[]>({
    queryKey: queryKeys.passkeys,
    queryFn: async ({ signal }) => (await api<{ passkeys: Passkey[] }>('/api/auth/webauthn/passkeys', { signal })).passkeys,
  });
}

function usePasskeyMutation<Variables, Result>(mutationFn: (variables: Variables) => Promise<Result>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.passkeys });
      void client.invalidateQueries({ queryKey: queryKeys.audit.all });
    },
  });
}

/** Asks the browser for a passkey and saves it. Gives false when the person cancelled. */
export function useRegisterPasskey() {
  return usePasskeyMutation(async (): Promise<boolean> => {
    const options = await api<PublicKeyCredentialCreationOptionsJSON>('/api/auth/webauthn/register/options', { method: 'POST' });
    if (typeof PublicKeyCredential === 'undefined' || !PublicKeyCredential.parseCreationOptionsFromJSON) {
      throw new ApiError('This browser cannot create passkeys.', { code: 'not_supported' });
    }
    let credential: PublicKeyCredential | null;
    try {
      credential = (await navigator.credentials.create({
        publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
      })) as PublicKeyCredential | null;
    } catch (error) {
      const { name } = error as Error;
      if (name === 'NotAllowedError' || name === 'AbortError') return false;
      if (name === 'InvalidStateError') {
        throw new ApiError('This device already has a passkey for your account.', { code: 'conflict' });
      }
      throw new ApiError('The browser could not create a passkey. Try again.', { code: 'not_supported' });
    }
    if (!credential) return false;
    await api('/api/auth/webauthn/register/verify', { method: 'POST', json: credential.toJSON() });
    return true;
  });
}

export function useRenamePasskey() {
  return usePasskeyMutation(({ id, name }: { id: string; name: string }) =>
    api<void>(passkeyUrl(id), { method: 'PATCH', json: { name } })
  );
}

/** Deletes a passkey here and tells the browser, so that it no longer offers it at sign-in. */
export function useDeletePasskey() {
  const client = useQueryClient();
  return usePasskeyMutation(async ({ id, webAuthnUserId }: Pick<Passkey, 'id' | 'webAuthnUserId'>): Promise<void> => {
    await api(passkeyUrl(id), { method: 'DELETE' });
    const rest = client.getQueryData<Passkey[]>(queryKeys.passkeys)?.filter((passkey) => passkey.id !== id);
    if (!rest || !webAuthnUserId || typeof PublicKeyCredential === 'undefined') return;
    // TypeScript does not know this method yet. The passkey is deleted, so a failure here changes nothing.
    const browser = PublicKeyCredential as unknown as { signalAllAcceptedCredentials?: (accepted: object) => Promise<void> };
    await browser
      .signalAllAcceptedCredentials?.({
        rpId: location.hostname,
        userId: webAuthnUserId,
        allAcceptedCredentialIds: rest.map((passkey) => passkey.id),
      })
      .catch(() => {});
  });
}
