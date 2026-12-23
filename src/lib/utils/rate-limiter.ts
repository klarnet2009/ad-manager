/**
 * IP-Based + Account-Based Login Rate Limiter
 *
 * Progressive cooldown strategy:
 *  - 5 failed attempts → 10 min lockout
 *  - 5 more failed attempts → 20 min lockout
 *  - Continues with 20 min lockout for subsequent blocks
 *  - All counters reset daily (midnight UTC)
 *
 * State lives in SQLite (`rate_limit_attempts` + `rate_limit_windows`), so a
 * lockout survives container restarts and redeploys.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * DISTRIBUTED RATE LIMITING ARCHITECTURE & PRODUCTION CONSIDERATIONS
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Current Implementation:
 *  - Single-node embedded SQLite persistence (`rate_limit_attempts` & `rate_limit_windows`)
 *  - Low latency (~0.1ms), zero external infrastructure required.
 *  - Perfect for single-instance Docker setups.
 *
 * Distributed Scaling Architecture (Multi-Instance / High Availability / Edge):
 *  When running multiple AD Manager container replicas behind a load balancer
 *  or deploying on serverless/edge environments, rate limiting state should be
 *  centralized in a distributed store:
 *
 *  Option 1: Redis / Valkey Cluster (Self-Hosted / Managed AWS ElastiCache / Azure Redis)
 *   - Install: `npm install ioredis`
 *   - Atomic increments with TTL (`INCR` + `EXPIRE` or sliding log with `ZADD`)
 *   - Example implementation pattern:
 *     ```typescript
 *     import Redis from 'ioredis';
 *     const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
 *
 *     export class RedisRateLimiter implements IRateLimiter {
 *       async check(ip: string): Promise<RateLimitResult> {
 *         const key = `ratelimit:ip:${ip}`;
 *         const count = parseInt((await redis.get(key)) || '0', 10);
 *         const ttl = await redis.ttl(key);
 *         return {
 *           allowed: count < MAX_ATTEMPTS,
 *           remainingAttempts: Math.max(0, MAX_ATTEMPTS - count),
 *           retryAfterSeconds: count >= MAX_ATTEMPTS ? Math.max(0, ttl) : 0,
 *         };
 *       }
 *       async recordFailure(ip: string): Promise<boolean> {
 *         const key = `ratelimit:ip:${ip}`;
 *         const count = await redis.incr(key);
 *         if (count === 1) await redis.expire(key, 900); // 15 min window
 *         return count >= MAX_ATTEMPTS;
 *       }
 *       async recordSuccess(ip: string): Promise<void> {
 *         await redis.del(`ratelimit:ip:${ip}`);
 *       }
 *     }
 *     ```
 *
 *  Option 2: Upstash Redis (Serverless / Edge HTTP)
 *   - Install: `npm install @upstash/redis @upstash/ratelimit`
 *   - REST-based, zero connection pooling overhead for edge workers and lambdas.
 *   - Example implementation pattern:
 *     ```typescript
 *     import { Redis } from '@upstash/redis';
 *     import { Ratelimit } from '@upstash/ratelimit';
 *
 *     const redis = new Redis({
 *       url: process.env.UPSTASH_REDIS_REST_URL!,
 *       token: process.env.UPSTASH_REDIS_REST_TOKEN!,
 *     });
 *     const ratelimit = new Ratelimit({
 *       redis,
 *       limiter: Ratelimit.slidingWindow(5, '10 m'),
 *       analytics: true,
 *     });
 *     ```
 *
 * Migration Steps:
 *  1. Deploy Redis instance/cluster or create Upstash database.
 *  2. Configure environment variables (`REDIS_URL` or `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`).
 *  3. Implement `IRateLimiter` interface.
 *  4. Conditionally instantiate `RedisRateLimiter` if `process.env.REDIS_URL` is set, falling back to `SqliteRateLimiter`.
 *  5. Execute atomic operations (using Lua scripts or MULTI/EXEC) to prevent race conditions.
 */

import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import {
  getAttempts,
  upsertAttempts,
  incrementWindow,
} from '@/lib/db/rate-limit';
import {
  saveChallenge,
  getChallenge,
  clearChallenge,
  validateChallengeIP,
} from '@/lib/db/sqlite';

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the lockout expires (only when allowed=false) */
  retryAfterSeconds: number;
  /** How many attempts remain before the next lockout */
  remainingAttempts: number;
}

/**
 * Interface for pluggable / swappable rate limiter implementations
 */
export interface IRateLimiter {
  check(ip: string): RateLimitResult | Promise<RateLimitResult>;
  recordFailure(ip: string): boolean | Promise<boolean>;
  recordSuccess(ip: string): void | Promise<void>;
}

/**
 * SQLite-backed rate limiter implementation (default)
 */
export class SqliteRateLimiter implements IRateLimiter {
  check(ip: string): RateLimitResult {
    return checkRateLimit(ip);
  }
  recordFailure(ip: string): boolean {
    recordFailedAttempt(ip);
    return !checkRateLimit(ip).allowed;
  }
  recordSuccess(ip: string): void {
    recordSuccessfulLogin(ip);
  }
}

/**
 * In-memory fallback rate limiter implementation
 */
export class InMemoryRateLimiter implements IRateLimiter {
  private attempts = new Map<string, { count: number; lockedUntil: number | null }>();

  check(ip: string): RateLimitResult {
    const record = this.attempts.get(ip);
    const now = Date.now();
    if (record?.lockedUntil && record.lockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil((record.lockedUntil - now) / 1000),
        remainingAttempts: 0,
      };
    }
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remainingAttempts: Math.max(0, MAX_ATTEMPTS - (record?.count || 0)),
    };
  }

  recordFailure(ip: string): boolean {
    const record = this.attempts.get(ip) || { count: 0, lockedUntil: null };
    record.count += 1;
    let locked = false;
    if (record.count >= MAX_ATTEMPTS) {
      record.lockedUntil = Date.now() + FIRST_LOCKOUT_MS;
      record.count = 0;
      locked = true;
    }
    this.attempts.set(ip, record);
    return locked;
  }

  recordSuccess(ip: string): void {
    this.attempts.delete(ip);
  }
}

// ──── Configuration ────

export const MAX_ATTEMPTS = 5;
const FIRST_LOCKOUT_MS = 10 * 60 * 1000;   // 10 minutes
const DEFAULT_LOCKOUT_MS = 20 * 60 * 1000;  // 20 minutes

// Namespace keys so the auth IP, auth account, and
// general-purpose windowed counters can never collide on the same SQLite key.
const IP_PREFIX = 'auth:ip:';
const ACCOUNT_PREFIX = 'auth:acct:';

// ──── Helpers ────

function startOfTodayUTC(now: number = Date.now()): number {
  // Truncate to midnight UTC.
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

interface NormalizedAttempts {
  attempts: number;
  lockoutCount: number;
  lockedUntil: number | null;
  firstAttemptAt: number;
  lastAttemptAt: number;
  dailyResetAt: number;
}

/**
 * Load the current attempt state for a key, applying the daily reset
 * transparently so callers always see a record bucketed against today.
 */
function loadOrInitAttempts(key: string, now: number): NormalizedAttempts {
  const today = startOfTodayUTC(now);
  const row = getAttempts(key);
  if (!row) {
    return {
      attempts: 0,
      lockoutCount: 0,
      lockedUntil: null,
      firstAttemptAt: now,
      lastAttemptAt: now,
      dailyResetAt: today,
    };
  }
  if (row.daily_reset_at !== today) {
    // Daily rollover. We reset the per-day attempt
    // counter but PRESERVE any active lockout (and the lockout_count that
    // produced it) so an attacker timing their attempts across midnight UTC
    // can't get the lockout wiped to zero. Once `locked_until` lapses, the
    // lockout naturally clears via `checkLockoutImpl`.
    const lockoutStillActive = row.locked_until !== null && row.locked_until > now;
    return {
      attempts: 0,
      lockoutCount: lockoutStillActive ? row.lockout_count : 0,
      lockedUntil: lockoutStillActive ? row.locked_until : null,
      firstAttemptAt: now,
      lastAttemptAt: now,
      dailyResetAt: today,
    };
  }
  return {
    attempts: row.count,
    lockoutCount: row.lockout_count,
    lockedUntil: row.locked_until,
    firstAttemptAt: row.first_attempt_at,
    lastAttemptAt: row.last_attempt_at,
    dailyResetAt: row.daily_reset_at,
  };
}

function persistAttempts(key: string, state: NormalizedAttempts): void {
  upsertAttempts({
    key,
    count: state.attempts,
    firstAttemptAt: state.firstAttemptAt,
    lastAttemptAt: state.lastAttemptAt,
    lockedUntil: state.lockedUntil,
    lockoutCount: state.lockoutCount,
    dailyResetAt: state.dailyResetAt,
  });
}

function checkLockoutImpl(key: string): RateLimitResult {
  const now = Date.now();
  const state = loadOrInitAttempts(key, now);

  if (state.lockedUntil && state.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((state.lockedUntil - now) / 1000),
      remainingAttempts: 0,
    };
  }

  // Lockout has expired — clear it (persist only if the record existed today).
  if (state.lockedUntil && state.lockedUntil <= now) {
    state.lockedUntil = null;
    persistAttempts(key, state);
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remainingAttempts: MAX_ATTEMPTS - state.attempts,
  };
}

function recordFailureImpl(key: string, label: string): boolean {
  const now = Date.now();
  const state = loadOrInitAttempts(key, now);

  state.attempts += 1;
  state.lastAttemptAt = now;

  let lockoutTriggered = false;
  if (state.attempts >= MAX_ATTEMPTS) {
    const lockoutMs = state.lockoutCount === 0 ? FIRST_LOCKOUT_MS : DEFAULT_LOCKOUT_MS;
    state.lockedUntil = now + lockoutMs;
    state.lockoutCount += 1;
    state.attempts = 0;
    lockoutTriggered = true;
    const minutes = lockoutMs / 60000;
    console.log(
      `[RATE-LIMIT] ${label} locked out for ${minutes} min (lockout #${state.lockoutCount} today)`,
    );
  }

  persistAttempts(key, state);
  return lockoutTriggered;
}

// ──── Public API (IP-Based) ────

/**
 * Check if a login attempt from this IP is allowed.
 * Call this BEFORE processing credentials.
 */
export function checkRateLimit(ip: string): RateLimitResult {
  return checkLockoutImpl(IP_PREFIX + ip);
}

/**
 * Record a failed login attempt for an IP. The login route calls this BEFORE
 * it checks the credentials, so that parallel requests cannot share one attempt.
 */
export function recordFailedAttempt(ip: string): void {
  recordFailureImpl(IP_PREFIX + ip, `IP ${ip}`);
}

/**
 * Take back the last recorded attempt, including a lockout it triggered. Used
 * when the credentials could not be checked at all, and after a sign-in, together
 * with the `earlier` failures of the same account.
 */
export function undoFailedAttempt(ip: string, earlier = 0): void {
  const now = Date.now();
  const key = IP_PREFIX + ip;
  const state = loadOrInitAttempts(key, now);
  if (state.attempts > 0) {
    state.attempts -= 1;
  } else if (state.lockedUntil && state.lockedUntil > now) {
    state.attempts = MAX_ATTEMPTS - 1;
    state.lockedUntil = null;
    state.lockoutCount -= 1;
  }
  state.attempts = Math.max(0, state.attempts - earlier);
  persistAttempts(key, state);
}

/**
 * Record a successful login for an IP.
 * Clears the attempt counter but keeps lockout history for the day.
 */
export function recordSuccessfulLogin(ip: string): void {
  const key = IP_PREFIX + ip;
  const row = getAttempts(key);
  if (!row) return;
  // Keep lockout_count so the *next* lockout still uses the longer duration:
  // lockout history is kept for the day.
  upsertAttempts({
    key,
    count: 0,
    firstAttemptAt: row.first_attempt_at,
    lastAttemptAt: Date.now(),
    lockedUntil: null,
    lockoutCount: row.lockout_count,
    dailyResetAt: row.daily_reset_at,
  });
}

/**
 * Get rate-limit status for an IP (for diagnostics / API responses).
 */
export function getRateLimitInfo(ip: string): {
  attempts: number;
  lockoutCount: number;
  lockedUntil: number | null;
} {
  const state = loadOrInitAttempts(IP_PREFIX + ip, Date.now());
  return {
    attempts: state.attempts,
    lockoutCount: state.lockoutCount,
    lockedUntil: state.lockedUntil,
  };
}

// ──── Public API (Account-Based) ────

/** One bucket per account however the name is typed. Hashed, because people type passwords into the name field. */
function accountKey(username: string): string {
  return ACCOUNT_PREFIX + createHash('sha256').update(username.trim().toLowerCase()).digest('hex').slice(0, 32);
}

/**
 * Check if a login attempt for this account is allowed.
 */
export function checkAccountRateLimit(username: string): RateLimitResult {
  return checkLockoutImpl(accountKey(username));
}

/**
 * Record a failed login attempt for an account.
 * Returns true if this attempt triggered a new lockout.
 */
export function recordFailedAccountAttempt(username: string): boolean {
  const key = accountKey(username);
  return recordFailureImpl(key, `Account ${key.slice(ACCOUNT_PREFIX.length, ACCOUNT_PREFIX.length + 12)}`);
}

/**
 * Record a successful login for an account.
 */
export function recordSuccessfulAccountLogin(username: string): void {
  const key = accountKey(username);
  const row = getAttempts(key);
  if (!row) return;
  upsertAttempts({
    key,
    count: 0,
    firstAttemptAt: row.first_attempt_at,
    lastAttemptAt: Date.now(),
    lockedUntil: null,
    lockoutCount: row.lockout_count,
    dailyResetAt: row.daily_reset_at,
  });
}

// Pruning is not scheduled here: src/lib/runtime/node-runtime.ts runs
// `pruneExpiredRateLimits()` from `src/lib/db/rate-limit.ts`.

// ──── General-Purpose Rate Limiting (fixed window) ────

interface GeneralRateLimitConfig {
  /** Max requests per window */
  limit: number;
  /** Window duration in seconds */
  windowSec: number;
  /** Prefix for the rate limit key */
  keyPrefix?: string;
}

interface RateLimitHeaders {
  'X-RateLimit-Limit': string;
  'X-RateLimit-Remaining': string;
  'X-RateLimit-Reset': string;
}

/**
 * Check general rate limit for an identifier (IP, user ID, etc.)
 * Returns rate limit headers to add to response.
 */
export function checkGeneralRateLimit(
  identifier: string,
  config: GeneralRateLimitConfig,
): { allowed: boolean; headers: RateLimitHeaders; retryAfterSeconds: number } {
  const key = `${config.keyPrefix || 'general'}:${identifier}`;
  const windowMs = config.windowSec * 1000;
  const now = Date.now();

  const row = incrementWindow(key, windowMs, now);
  const resetAtMs = row.window_start + row.window_ms;
  const remaining = Math.max(0, config.limit - row.count);
  const resetAtSec = Math.max(0, Math.ceil((resetAtMs - now) / 1000));

  return {
    allowed: row.count <= config.limit,
    headers: {
      'X-RateLimit-Limit': String(config.limit),
      'X-RateLimit-Remaining': String(remaining),
      'X-RateLimit-Reset': String(Math.ceil(resetAtMs / 1000)),
    },
    retryAfterSeconds: row.count > config.limit ? resetAtSec : 0,
  };
}

/**
 * Apply rate limit to a Next.js API route handler.
 * Returns rate limit headers for response.
 */
export function getRateLimitHeaders(
  identifier: string,
  config: GeneralRateLimitConfig,
): RateLimitHeaders {
  const result = checkGeneralRateLimit(identifier, config);
  return result.headers;
}

/**
 * Combined rate limit check + response helper.
 * Returns null if allowed, or a NextResponse with 429 if blocked.
 */
export function checkRateLimitResponse(
  identifier: string,
  config: GeneralRateLimitConfig,
): NextResponse | null {
  const result = checkGeneralRateLimit(identifier, config);

  if (result.allowed) {
    return null;
  }

  return NextResponse.json(
    { error: 'Too many requests. Please try again later.' },
    {
      status: 429,
      headers: {
        ...result.headers,
        'Retry-After': String(result.retryAfterSeconds),
      },
    },
  );
}

// ──── WebAuthn Challenge Store Helpers ────

/**
 * Save a WebAuthn challenge bound to session token, IP, and optional user agent.
 */
export function saveWebAuthnChallenge(
  key: string,
  challenge: string,
  ip: string,
  sessionToken?: string,
  expiresInMs: number = 5 * 60 * 1000,
  userAgent?: string,
): void {
  saveChallenge(key, challenge, undefined, ip, 'preferred', sessionToken, userAgent, expiresInMs);
}

/**
 * Retrieve and validate a WebAuthn challenge by session token, IP, and optional user agent.
 */
export function getWebAuthnChallenge(
  key: string,
  sessionToken?: string,
  ip?: string,
  userAgent?: string,
): { challenge: string; userId?: string } | null {
  const challenge = getChallenge(key);
  if (!challenge) return null;

  if (sessionToken && challenge.sessionToken && challenge.sessionToken !== sessionToken) {
    console.warn('[WEBAUTHN] Challenge session mismatch');
    clearChallenge(key);
    return null;
  }

  if (ip && !validateChallengeIP(key, ip)) {
    console.warn('[WEBAUTHN] Challenge IP mismatch');
    clearChallenge(key);
    return null;
  }

  if (userAgent && challenge.userAgent && challenge.userAgent !== userAgent) {
    console.warn('[WEBAUTHN] Challenge user agent mismatch');
    clearChallenge(key);
    return null;
  }

  return { challenge: challenge.challenge, userId: challenge.userId };
}

/**
 * Clear a WebAuthn challenge on completion or failure.
 */
export function clearWebAuthnChallenge(key: string): void {
  clearChallenge(key);
}
