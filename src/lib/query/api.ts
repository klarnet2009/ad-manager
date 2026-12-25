/**
 * The only way signed-in pages talk to the API: CSRF token, time limit, and one
 * error type. The sign-in and setup pages keep their own requests.
 */

import { csrfFetch } from '@/lib/utils/csrf-client';
import type { ErrorCode } from '@/lib/types/api';
import { needsTypedName } from '@/lib/utils/confirmation';
import { codeForStatus } from '@/lib/utils/error-code';

/** The codes of the server, three for a request without an answer, and one for a list. */
export type ApiErrorCode =
  | ErrorCode
  /** No answer within the time limit. */
  | 'timeout'
  /** The connection broke before the whole answer came. */
  | 'network'
  /** The server could not be reached, so nothing was sent. */
  | 'offline'
  /** The list changed between two of its pages, so the next one does not follow. */
  | 'list_changed';

export class ApiError extends Error {
  readonly name = 'ApiError';
  /** 0 when there was no answer. */
  readonly status: number;
  readonly code: ApiErrorCode;
  /** For the server log, when the server sent one. */
  readonly requestId?: string;
  /** Seconds to wait, with `rate_limited`. */
  readonly retryAfter?: number;
  /** The whole answer, for routes that send more than an error text. */
  readonly data: Record<string, unknown>;

  constructor(
    message: string,
    options: { status?: number; code: ApiErrorCode; requestId?: string; retryAfter?: number; data?: Record<string, unknown> }
  ) {
    super(message);
    this.status = options.status ?? 0;
    this.code = options.code;
    this.requestId = options.requestId;
    this.retryAfter = options.retryAfter;
    this.data = options.data ?? {};
  }

  /** The change may have been made although no answer says so. */
  get outcomeUnknown(): boolean {
    return ['timeout', 'network', 'result_unknown'].includes(this.code) || this.status === 502 || this.status === 504;
  }
}

export function errorMessage(error: unknown, fallback = 'Something went wrong. Try again.'): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

const STATUS_MESSAGES: Record<number, string> = {
  401: 'Your session ended. Sign in in a new tab, then try again.',
  403: 'You do not have permission to do this.',
  404: 'The object was not found. It may have been deleted or moved.',
  429: 'Too many requests. Wait a minute, then try again.',
  502: 'The server is not available. Try again in a moment.',
  503: 'The directory is not available. Try again in a moment.',
  504: 'The server did not answer in time. Try again.',
};

/** Reads the error answer of a route. A proxy in between may answer with HTML or with nothing. */
export async function toApiError(response: Response): Promise<ApiError> {
  const { status } = response;
  const data: Record<string, unknown> = await response
    .json()
    .then((body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : {}))
    .catch(() => ({}));
  const sent = [data.error, data.message].find((value): value is string => typeof value === 'string' && value.trim() !== '');
  // The server only says "Authentication required", which does not tell anybody what to do.
  const isSessionOver = status === 401 && (!sent || /^(authentication required|unauthorized)$/i.test(sent));
  const message = (isSessionOver ? undefined : sent) ?? STATUS_MESSAGES[status] ?? `The server answered with an error (${status}).`;
  const code = needsTypedName(message)
    ? 'name_required'
    : typeof data.code === 'string'
      ? (data.code as ErrorCode)
      : codeForStatus(status);
  const retryAfter = Number.parseInt(response.headers?.get('Retry-After') ?? '', 10);
  return new ApiError(message, {
    status,
    code,
    requestId: typeof data.requestId === 'string' ? data.requestId : (response.headers?.get('X-Request-ID') ?? undefined),
    retryAfter: Number.isNaN(retryAfter) ? undefined : retryAfter,
    data,
  });
}

export interface ApiInit {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Sent as JSON. */
  json?: unknown;
  /** Query string. Empty values are left out. */
  params?: object;
  signal?: AbortSignal;
  /** 0 for no limit. */
  timeoutMs?: number;
}

const READ_TIMEOUT_MS = 20_000;
/** Longer than any single write takes on the server, whose own limits answer first. */
const WRITE_TIMEOUT_MS = 60_000;

function withParams(url: string, params: object): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    // A list becomes "a,b".
    const text = value === undefined || value === null ? '' : String(value);
    if (text) query.set(key, text);
  }
  return query.size > 0 ? `${url}?${query}` : url;
}

/** Like `api`, for the few callers that need the headers of the answer. Rejects when it is not 2xx. */
export async function apiResponse(url: string, init: ApiInit = {}): Promise<Response> {
  const { method = 'GET', json, params, signal } = init;
  const isRead = method === 'GET';
  const timeoutMs = init.timeoutMs ?? (isRead ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
  const signals = [signal, timeout].filter((item): item is AbortSignal => !!item);

  let response: Response;
  try {
    response = await csrfFetch(params ? withParams(url, params) : url, {
      method,
      ...(json === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) }),
      ...(signals.length > 0 ? { signal: AbortSignal.any(signals) } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timeout?.aborted) {
      throw new ApiError(
        isRead
          ? 'The directory did not answer in time. Check the connection and try again.'
          : 'The server did not answer in time. The change may have been made: check it before you try again.',
        { code: 'timeout' }
      );
    }
    // A read changes nothing, and a write without its CSRF token was never sent.
    if (isRead || (error as Error).name === 'CsrfTokenError') {
      throw new ApiError('The server could not be reached. Check your connection and try again.', { code: 'offline' });
    }
    throw new ApiError(
      'The connection to the server was lost. The change may have been made: check it before you try again.',
      { code: 'network' }
    );
  }
  if (!response.ok) throw await toApiError(response);
  return response;
}

/** Sends a request and returns the JSON answer. Rejects with an `ApiError`. */
export async function api<T>(url: string, init?: ApiInit): Promise<T> {
  const response = await apiResponse(url, init);
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError('The answer of the server was incomplete. Check the result before you try again.', {
      status: response.status,
      code: 'network',
    });
  }
}

/** `/api/users/<id>/enable`. The id is a DN or a name. */
export function objectUrl(collection: 'users' | 'groups' | 'computers' | 'ous' | 'gpo', id: string, action?: string): string {
  return `/api/${collection}/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;
}
