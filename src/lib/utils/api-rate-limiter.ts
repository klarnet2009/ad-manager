/**
 * API request limiter, backed by the SQLite `rate_limit_windows` table. Used by
 * `src/lib/utils/api-protection.ts`.
 *
 * Cleanup is not scheduled here: src/lib/runtime/node-runtime.ts runs
 * `pruneExpiredRateLimits()` from `src/lib/db/rate-limit.ts`.
 */
import { incrementWindow } from '@/lib/db/rate-limit';

const WINDOW_MS = 60 * 1000;

/**
 * Requests per minute for one signed-in account. A list of 10,000 rows in pages
 * of 100 is 100 requests, and it is read again after a change.
 */
const ACCOUNT_LIMITS = { standard: 600, search: 300, mutation: 120 };

/** Requests without a valid session only get a 401, so they need far less. */
const ADDRESS_LIMITS = { standard: 100, search: 30, mutation: 50 };

export type LimiterType = keyof typeof ACCOUNT_LIMITS;

export interface APIRateLimit {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Milliseconds until the window ends. */
  resetIn: number;
}

/** Count one request of an account, or of an address when nobody is signed in. */
export function countRequest(type: LimiterType, by: { account: string } | { address: string }): APIRateLimit {
  const now = Date.now();
  const limit = 'account' in by ? ACCOUNT_LIMITS[type] : ADDRESS_LIMITS[type];
  const key = 'account' in by ? `account:${by.account}` : `address:${by.address}`;
  const row = incrementWindow(`api:${type}:${key}`, WINDOW_MS, now);
  return {
    allowed: row.count <= limit,
    limit,
    remaining: Math.max(0, limit - row.count),
    resetIn: WINDOW_MS - (now - row.window_start),
  };
}

export function getRateLimitHeaders(result: APIRateLimit): Record<string, string> {
  const resetInSeconds = String(Math.ceil(result.resetIn / 1000));
  return {
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': resetInSeconds,
    ...(result.allowed ? {} : { 'Retry-After': resetInSeconds }),
  };
}
