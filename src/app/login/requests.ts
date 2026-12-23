/**
 * The requests of the sign-in page. There is no session yet, so there is no CSRF
 * token either, and `api()` cannot be used.
 */
/* eslint-disable no-restricted-syntax */

export const postJson = (url: string, body?: unknown) =>
  fetch(url, {
    method: 'POST',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });

/** A proxy in between may answer with HTML or with nothing. */
export const readJson = (response: Response): Promise<any> => response.json().catch(() => ({}));

const UNREACHABLE = 'The server did not answer. Check your connection and try again.';

/** `fetch` reports a lost connection as a TypeError, whose text means nothing to a person. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof TypeError) return UNREACHABLE;
  return error instanceof Error && error.message ? error.message : fallback;
}
