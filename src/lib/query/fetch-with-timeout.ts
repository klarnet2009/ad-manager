/**
 * Bounded client-side fetches for directory data.
 *
 * LDAP retries are intentionally resilient on the server, but an admin UI
 * must still give a person a predictable escape route when a controller is
 * offline. React Query passes an AbortSignal when a query becomes obsolete;
 * combine it with a visible 20-second deadline so stale screens do not keep
 * a loading skeleton indefinitely.
 */

import { csrfFetch } from '@/lib/utils/csrf-client';

const DIRECTORY_REQUEST_TIMEOUT_MS = 20_000;

export async function fetchWithDirectoryTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(DIRECTORY_REQUEST_TIMEOUT_MS);
  const signal = init.signal
    ? AbortSignal.any([init.signal, timeoutSignal])
    : timeoutSignal;

  try {
    return await csrfFetch(input, { ...init, signal });
  } catch (error) {
    if (timeoutSignal.aborted) {
      throw new Error('The directory request timed out. Check connectivity and try again.');
    }
    throw error;
  }
}
