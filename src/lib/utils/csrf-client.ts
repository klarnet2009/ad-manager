/**
 * CSRF-aware fetch helper for client components.
 *
 * Double-submit cookie pattern (see src/lib/utils/csrf.ts):
 *  - server sets HttpOnly `csrf-token` cookie + returns the same token in
 *    JSON body
 *  - browser auto-attaches the cookie on subsequent requests
 *  - client must read the token once from JSON body, remember it in
 *    memory, and echo it as `x-csrf-token` header on every mutation
 *
 * Use `csrfFetch` as a drop-in replacement for `fetch()` in any client-
 * side mutating request (POST/PUT/PATCH/DELETE). GETs are passed through
 * without the header — the server short-circuits CSRF for read methods.
 *
 * Tokens are valid for 24h; if a mutation returns 403 with the CSRF
 * error shape, the helper refetches the token once and retries.
 */

import { mayGoToSignIn } from '@/components/layout/leave';
import { clearSessionCache } from '@/lib/hooks/use-session';

const CSRF_ENDPOINT = '/api/auth/csrf';
const HEADER_NAME = 'x-csrf-token';
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

let cachedToken: string | null = null;
let inflight: Promise<string> | null = null;

/** Its name tells `lib/query/api.ts` that the change itself was not sent. */
class CsrfTokenError extends Error {
  readonly name = 'CsrfTokenError';
}

async function fetchToken(): Promise<string> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      // CSRF endpoint is trivial server-side (random token + cookie), so any
      // 5xx is a transient reverse-proxy issue, not an app bug. Retry twice
      // with backoff before surfacing to the user.
      const attempts = 3;
      let lastErr: unknown = null;
      for (let i = 0; i < attempts; i++) {
        try {
          const res = await fetch(CSRF_ENDPOINT, { credentials: 'same-origin' });
          if (res.ok) {
            const data = (await res.json()) as { token?: string };
            if (!data?.token) throw new Error('CSRF token missing from response');
            cachedToken = data.token;
            return data.token;
          }
          if (res.status < 500 || i === attempts - 1) {
            throw new Error(`CSRF token request failed: ${res.status}`);
          }
          lastErr = new Error(`CSRF token request failed: ${res.status}`);
        } catch (err) {
          lastErr = err;
          if (i === attempts - 1) break;
        }
        await new Promise((r) => setTimeout(r, 250 * Math.pow(2, i)));
      }
      throw new CsrfTokenError(lastErr instanceof Error ? lastErr.message : 'CSRF token request failed');
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

async function ensureToken(): Promise<string> {
  if (cachedToken) return cachedToken;
  return fetchToken();
}

function methodOf(init?: RequestInit): string {
  return (init?.method ?? 'GET').toUpperCase();
}

/** Extract a string URL from a fetch input (string | URL | Request). */
function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  // Request
  return input.url;
}

// Guards against multiple 401 handlers stomping on each other when several
// requests fail in parallel — only the first one fires the redirect.
let sessionExpiredHandled = false;
/** An editor kept the page for its unsaved changes. The next good answer means that somebody has signed in again. */
let sessionIsHeld = false;

/**
 * Handle a 401 from an API call: clear local CSRF + session caches, ask any
 * open editor, then redirect to /login with a `?redirect=` query
 * pointing back to the current page so the user can resume after re-auth. An
 * editor with unsaved changes can refuse that and says itself what to do.
 *
 * Skips when:
 *  - not in a browser
 *  - the URL isn't an /api/* route
 *  - the URL is an /api/auth/* route (the session probe itself can't loop)
 *  - the user is already on /login or /setup
 */
function maybeHandleUnauthorized(input: RequestInfo | URL, status: number): void {
  if (sessionIsHeld && status < 400) {
    sessionIsHeld = false;
    // The end of the new session is not known yet.
    clearSessionCache();
  }
  if (status !== 401) return;
  if (typeof window === 'undefined') return;
  if (sessionExpiredHandled) return;

  const url = urlOf(input);
  if (!url.includes('/api/')) return;

  // Pull just the pathname so we can match cleanly regardless of absolute vs
  // relative URLs. `new URL(url, location.origin)` handles both.
  let apiPath: string;
  try {
    apiPath = new URL(url, window.location.origin).pathname;
  } catch {
    apiPath = url;
  }
  // Don't trigger from the auth endpoints themselves — they're the ones that
  // return 401 by design (session probe, login failure, etc.).
  if (apiPath.startsWith('/api/auth/')) return;
  if (apiPath.endsWith('/api/auth/session')) return;

  const here = window.location.pathname;
  if (here.startsWith('/login') || here.startsWith('/setup')) return;

  cachedToken = null;
  if (!mayGoToSignIn()) {
    sessionIsHeld = true;
    return;
  }
  sessionExpiredHandled = true;
  try {
    clearSessionCache();
  } catch {
    /* non-fatal */
  }
  const redirectTo = window.location.pathname + window.location.search;
  window.location.href = '/login?ended=1&redirect=' + encodeURIComponent(redirectTo);
}

function maybeHandleRateLimit(res: Response): void {
  if (res.status !== 429) return;
  if (typeof window === 'undefined') return;

  const retryAfterHeader = res.headers.get('Retry-After');
  const retryAfter = retryAfterHeader ? parseInt(retryAfterHeader, 10) : undefined;

  try {
    window.dispatchEvent(
      new CustomEvent('app:rate-limited', {
        detail: {
          retryAfter: isNaN(retryAfter as number) ? undefined : retryAfter,
          status: 429,
        },
      })
    );
  } catch {
    /* CustomEvent unsupported — ignore */
  }
}

export async function csrfFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const method = methodOf(init);
  if (READ_METHODS.has(method)) {
    const res = await fetch(input, init);
    maybeHandleUnauthorized(input, res.status);
    maybeHandleRateLimit(res);
    return res;
  }

  const sendWithToken = async (token: string) => {
    const headers = new Headers(init.headers);
    headers.set(HEADER_NAME, token);
    return fetch(input, { ...init, headers, credentials: init.credentials ?? 'same-origin' });
  };

  const token = await ensureToken();
  let res = await sendWithToken(token);

  // Token expired / cookie cleared after logout → refetch once and retry.
  if (res.status === 403) {
    const cloned = res.clone();
    try {
      const body = (await cloned.json()) as { error?: string };
      if (body?.error === 'Invalid or missing CSRF token') {
        cachedToken = null;
        const fresh = await fetchToken();
        res = await sendWithToken(fresh);
      }
    } catch {
      // Body wasn't JSON — leave the 403 as-is.
    }
  }

  maybeHandleUnauthorized(input, res.status);
  maybeHandleRateLimit(res);
  return res;
}

/** Drop the cached token (call on logout). */
export function resetCsrfToken(): void {
  cachedToken = null;
}

/**
 * Safely parse error response, handling both JSON errors and non-JSON gateway/proxy errors.
 */
export async function parseErrorResponse(response: Response, defaultMessage?: string): Promise<string> {
  try {
    const text = await response.text();
    
    // Check if the response is JSON
    try {
      const data = JSON.parse(text);
      if (data && typeof data === 'object') {
        const errorMsg = data.error || data.message || data.msg;
        if (typeof errorMsg === 'string' && errorMsg.trim()) {
          return errorMsg;
        }
      }
    } catch {
      // Not a valid JSON response, proceed to HTML/text parsing
    }

    // Identify gateway timeout (504)
    const normalizedText = text.toLowerCase().replace(/time-out/g, 'timeout');
    if (response.status === 504 || normalizedText.includes('gateway timeout')) {
      return 'Gateway Timeout: The server did not receive a timely response from the upstream server. Please try again.';
    }

    // Identify bad gateway (502)
    if (response.status === 502 || normalizedText.includes('bad gateway')) {
      return 'Bad Gateway: The server received an invalid response from the upstream server. Please try again.';
    }

    // Fallback: if text is short and not HTML, return it directly
    const trimmed = text.trim();
    if (trimmed && trimmed.length < 200 && !trimmed.startsWith('<')) {
      return trimmed;
    }

    return defaultMessage || `Request failed with status ${response.status}`;
  } catch {
    return defaultMessage || `Request failed with status ${response.status}`;
  }
}
