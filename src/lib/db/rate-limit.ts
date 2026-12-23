/**
 * SQLite-backed storage for the rate-limit state used by
 * `src/lib/utils/rate-limiter.ts` and `src/lib/utils/api-rate-limiter.ts`, so
 * that it survives restarts. Two tables back two limiter shapes:
 *
 *   - rate_limit_attempts: progressive lockouts (auth IP + account). Tracks
 *     attempts/lockout_count/locked_until + a daily reset checkpoint.
 *   - rate_limit_windows:  fixed-window counters (general/API/WebAuthn).
 *
 * All upserts are single-statement (INSERT ... ON CONFLICT DO UPDATE ...) so
 * concurrent requests on the same key can't race a SELECT/UPDATE pair.
 * Prepared statements are cached at module load — these helpers run on every
 * request, so per-call `db.prepare(...)` would be wasteful.
 */
import db from './sqlite';

// ──── Types ────

export interface AttemptsRow {
  key: string;
  count: number;
  first_attempt_at: number;
  last_attempt_at: number;
  locked_until: number | null;
  lockout_count: number;
  daily_reset_at: number;
}

export interface WindowRow {
  key: string;
  count: number;
  window_start: number;
  window_ms: number;
}

// ──── Prepared statements ────

const selectAttempts = db.prepare<[string], AttemptsRow>(
  'SELECT key, count, first_attempt_at, last_attempt_at, locked_until, lockout_count, daily_reset_at FROM rate_limit_attempts WHERE key = ?',
);

const upsertAttemptsStmt = db.prepare(`
  INSERT INTO rate_limit_attempts (
    key, count, first_attempt_at, last_attempt_at, locked_until, lockout_count, daily_reset_at
  ) VALUES (
    @key, @count, @first_attempt_at, @last_attempt_at, @locked_until, @lockout_count, @daily_reset_at
  )
  ON CONFLICT(key) DO UPDATE SET
    count = excluded.count,
    first_attempt_at = excluded.first_attempt_at,
    last_attempt_at = excluded.last_attempt_at,
    locked_until = excluded.locked_until,
    lockout_count = excluded.lockout_count,
    daily_reset_at = excluded.daily_reset_at
`);

const clearAttemptsStmt = db.prepare<[string]>('DELETE FROM rate_limit_attempts WHERE key = ?');

const selectWindow = db.prepare<[string], WindowRow>(
  'SELECT key, count, window_start, window_ms FROM rate_limit_windows WHERE key = ?',
);

// Atomic window increment. If the row doesn't exist,
// insert with count=1; if it exists but the window has expired, reset to 1;
// otherwise bump count by one. All in one statement so two concurrent requests
// can't both see "expired" and create competing fresh windows.
const incrementWindowStmt = db.prepare(`
  INSERT INTO rate_limit_windows (key, count, window_start, window_ms)
  VALUES (@key, 1, @now, @window_ms)
  ON CONFLICT(key) DO UPDATE SET
    count = CASE
      WHEN @now - window_start >= rate_limit_windows.window_ms THEN 1
      ELSE rate_limit_windows.count + 1
    END,
    window_start = CASE
      WHEN @now - window_start >= rate_limit_windows.window_ms THEN @now
      ELSE rate_limit_windows.window_start
    END,
    window_ms = @window_ms
`);

const clearWindowStmt = db.prepare<[string]>('DELETE FROM rate_limit_windows WHERE key = ?');

const pruneExpiredAttemptsStmt = db.prepare<[number, number]>(
  // Drop yesterday's records that are no longer locked.
  'DELETE FROM rate_limit_attempts WHERE daily_reset_at < ? AND (locked_until IS NULL OR locked_until <= ?)',
);

const pruneExpiredWindowsStmt = db.prepare<[number, number]>(
  // Drop windows whose own duration elapsed >5min ago.
  'DELETE FROM rate_limit_windows WHERE window_start + window_ms + ? < ?',
);

// ──── Attempts (progressive lockouts) ────

export function getAttempts(key: string): AttemptsRow | undefined {
  return selectAttempts.get(key);
}

export interface UpsertAttemptsInput {
  key: string;
  count: number;
  firstAttemptAt: number;
  lastAttemptAt: number;
  lockedUntil: number | null;
  lockoutCount: number;
  dailyResetAt: number;
}

export function upsertAttempts(input: UpsertAttemptsInput): void {
  upsertAttemptsStmt.run({
    key: input.key,
    count: input.count,
    first_attempt_at: input.firstAttemptAt,
    last_attempt_at: input.lastAttemptAt,
    locked_until: input.lockedUntil,
    lockout_count: input.lockoutCount,
    daily_reset_at: input.dailyResetAt,
  });
}

export function clearAttempts(key: string): void {
  clearAttemptsStmt.run(key);
}

// ──── Windows (fixed-window counters) ────

export function getWindow(key: string): WindowRow | undefined {
  return selectWindow.get(key);
}

/**
 * Atomically bumps the window counter and returns the post-increment state.
 * If the window has elapsed, a new window starts at `now` with count=1.
 */
export function incrementWindow(key: string, windowMs: number, now: number = Date.now()): WindowRow {
  incrementWindowStmt.run({ key, window_ms: windowMs, now });
  // SAFE: the upsert above guarantees a row exists for this key.
  return selectWindow.get(key) as WindowRow;
}

export function clearWindow(key: string): void {
  clearWindowStmt.run(key);
}

// ──── Pruning (scheduled by src/lib/runtime/node-runtime.ts) ────

/**
 * Drop stale rate-limit rows. Returns total rows deleted across both tables.
 * Safe to call concurrently with normal request traffic — the prune predicates
 * never touch rows that are still active.
 */
export function pruneExpiredRateLimits(now: number = Date.now()): number {
  const staleAfterMs = 5 * 60 * 1000; // grace period after a window ends
  const attempts = pruneExpiredAttemptsStmt.run(now, now).changes;
  const windows = pruneExpiredWindowsStmt.run(staleAfterMs, now).changes;
  return attempts + windows;
}
