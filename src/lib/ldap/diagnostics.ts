/**
 * In-process LDAP call diagnostics — cheap counters + a small ring buffer,
 * no disk I/O. Complements the SQLite-persisted `ldap_slow_operations` table
 * (src/lib/db/diagnostics.ts): this module answers "how is THIS process
 * doing right now" instantly (no query), the persisted table answers "has
 * this gotten worse over the last days" (survives restarts).
 *
 * Populated from src/lib/ldap/client.ts's withLdap() — the single choke
 * point every service calls through.
 */

export type LdapCallOutcome = 'ok' | 'timeout' | 'error';

export interface RecentLdapOp {
  timestamp: string;
  durationMs: number;
  idempotent: boolean;
  outcome: LdapCallOutcome;
  errorName?: string;
}

const RING_MAX = 50;
const DEFAULT_SLOW_MS = 3000;

const ring: RecentLdapOp[] = [];
let totalCalls = 0;
let slowCalls = 0;
let timeoutCalls = 0;
let errorCalls = 0;
const bootedAt = Date.now();

/** `LDAP_SLOW_MS` env, defaulting to 3000ms. Read live (not cached) so it can be tuned without a restart in dev. */
export function getLdapSlowThresholdMs(): number {
  const raw = Number(process.env.LDAP_SLOW_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_SLOW_MS;
}

/**
 * Record the outcome of one withLdap() call. Cheap (a few increments + an
 * array push only on the slow/error path) — safe to call on every LDAP
 * operation without measurable overhead.
 */
export function recordLdapCall(durationMs: number, idempotent: boolean, outcome: LdapCallOutcome, errorName?: string): void {
  totalCalls++;
  const isSlow = durationMs >= getLdapSlowThresholdMs();
  if (isSlow) slowCalls++;
  if (outcome === 'timeout') timeoutCalls++;
  if (outcome === 'error') errorCalls++;

  if (isSlow || outcome !== 'ok') {
    ring.push({
      timestamp: new Date().toISOString(),
      durationMs: Math.round(durationMs),
      idempotent,
      outcome,
      errorName,
    });
    if (ring.length > RING_MAX) ring.shift();
  }
}

export interface LdapDiagnosticsSnapshot {
  bootedAt: string;
  totalCalls: number;
  slowCalls: number;
  timeoutCalls: number;
  errorCalls: number;
  slowThresholdMs: number;
  /** Most-recent-first. */
  recentOps: RecentLdapOp[];
}

export function getLdapDiagnosticsSnapshot(): LdapDiagnosticsSnapshot {
  return {
    bootedAt: new Date(bootedAt).toISOString(),
    totalCalls,
    slowCalls,
    timeoutCalls,
    errorCalls,
    slowThresholdMs: getLdapSlowThresholdMs(),
    recentOps: [...ring].reverse(),
  };
}
