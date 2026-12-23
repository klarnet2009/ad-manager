/**
 * API request limiter, backed by the SQLite `rate_limit_windows` table. The
 * factory returns a `(key) => { allowed, remaining, resetIn }` function, used
 * by `src/lib/utils/api-protection.ts`.
 */
import { incrementWindow, getWindow } from '@/lib/db/rate-limit';

interface APIRateLimitConfig {
  windowMs: number;      // Time window in ms
  maxRequests: number;   // Max requests per window
  keyPrefix?: string;    // Prefix for storage keys
}

const defaultConfig: APIRateLimitConfig = {
  windowMs: 60 * 1000,    // 1 minute
  maxRequests: 100,        // 100 requests per minute
  keyPrefix: 'api',
};

// For distributed deployment support, export these functions:
export function createAPIRateLimiter(config: Partial<APIRateLimitConfig> = {}) {
  const cfg = { ...defaultConfig, ...config };

  return function checkAPIRateLimit(
    key: string,
    increment = true,
  ): { allowed: boolean; remaining: number; resetIn: number } {
    const now = Date.now();
    const storeKey = `${cfg.keyPrefix}:${key}`;

    // `increment === false` is a read-only peek used
    // by callers that want to inspect remaining quota without consuming it.
    // The SQL upsert always increments; for the peek path we read the row
    // directly and synthesize the same shape without a write.
    if (!increment) {
      const existing = getWindow(storeKey);
      if (!existing || now - existing.window_start >= cfg.windowMs) {
        return {
          allowed: true,
          remaining: cfg.maxRequests,
          resetIn: cfg.windowMs,
        };
      }
      const blocked = existing.count >= cfg.maxRequests;
      return {
        allowed: !blocked,
        remaining: blocked ? 0 : cfg.maxRequests - existing.count,
        resetIn: cfg.windowMs - (now - existing.window_start),
      };
    }

    const row = incrementWindow(storeKey, cfg.windowMs, now);

    if (row.count > cfg.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        resetIn: cfg.windowMs - (now - row.window_start),
      };
    }

    return {
      allowed: true,
      remaining: cfg.maxRequests - row.count,
      resetIn: cfg.windowMs - (now - row.window_start),
    };
  };
}

// Pre-configured limiters for different endpoint types
export const standardLimiter = createAPIRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 100,
  keyPrefix: 'api:std',
});

export const searchLimiter = createAPIRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 30,  // Search is expensive
  keyPrefix: 'api:search',
});

export const mutationLimiter = createAPIRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 50,
  keyPrefix: 'api:mut',
});

// Cleanup is not scheduled here: src/lib/runtime/node-runtime.ts runs
// `pruneExpiredRateLimits()` from `src/lib/db/rate-limit.ts`.

export function getRateLimitHeaders(result: { remaining: number; resetIn: number }): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetIn / 1000)),
  };

  if (result.resetIn > 0 && result.remaining === 0) {
    headers['Retry-After'] = String(Math.ceil(result.resetIn / 1000));
  }

  return headers;
}
