/**
 * Persisted LDAP slow-operation log — queries against the `ldap_slow_operations`
 * table (schema declared centrally in ./sqlite.ts, same convention as
 * rate-limit.ts). Written from src/lib/ldap/client.ts's withLdap() choke
 * point whenever a call is slow, times out, or errors; read by
 * /api/diagnostics for the admin-facing Settings → Diagnostics tab.
 *
 * It shows whether LDAP is behind slow requests or gateway timeouts without
 * shell access to container logs, and the data survives restarts/redeploys.
 */

import { assertRetentionDays } from '../config/retention';
import db from './sqlite';

export type SlowOperationOutcome = 'ok' | 'timeout' | 'error';

export interface SlowOperationInput {
  durationMs: number;
  idempotent: boolean;
  outcome: SlowOperationOutcome;
  errorName?: string | null;
  requestId?: string | null;
}

export interface SlowOperationRow {
  id: number;
  timestamp: string;
  durationMs: number;
  idempotent: boolean;
  outcome: SlowOperationOutcome;
  errorName: string | null;
  requestId: string | null;
}

const insertStmt = db.prepare(`
  INSERT INTO ldap_slow_operations (timestamp, durationMs, idempotent, outcome, errorName, requestId)
  VALUES (@timestamp, @durationMs, @idempotent, @outcome, @errorName, @requestId)
`);

const recentStmt = db.prepare(`
  SELECT id, timestamp, durationMs, idempotent, outcome, errorName, requestId
  FROM ldap_slow_operations
  ORDER BY id DESC
  LIMIT @limit
`);

const countSinceStmt = db.prepare(`
  SELECT
    COUNT(*) AS total,
    SUM(CASE WHEN outcome = 'timeout' THEN 1 ELSE 0 END) AS timeouts,
    SUM(CASE WHEN outcome = 'error' THEN 1 ELSE 0 END) AS errors
  FROM ldap_slow_operations
  WHERE timestamp >= @since
`);

const pruneStmt = db.prepare(`DELETE FROM ldap_slow_operations WHERE timestamp < @cutoff`);

/**
 * Record one slow/timeout/error LDAP call. Best-effort: a write failure here
 * must never surface to the caller — the LDAP operation itself already
 * completed (or failed) before this is invoked, so losing a diagnostics row
 * is far preferable to letting a logging bug take down a real request.
 */
export function recordSlowOperation(input: SlowOperationInput): void {
  try {
    insertStmt.run({
      timestamp: new Date().toISOString(),
      durationMs: Math.round(input.durationMs),
      idempotent: input.idempotent ? 1 : 0,
      outcome: input.outcome,
      errorName: input.errorName ?? null,
      requestId: input.requestId ?? null,
    });
  } catch (err) {
    console.error('[DIAGNOSTICS] Failed to record slow LDAP operation:', err);
  }
}

function toRow(raw: any): SlowOperationRow {
  return {
    id: raw.id,
    timestamp: raw.timestamp,
    durationMs: raw.durationMs,
    idempotent: raw.idempotent === 1,
    outcome: raw.outcome,
    errorName: raw.errorName,
    requestId: raw.requestId,
  };
}

export function getRecentSlowOperations(limit = 50): SlowOperationRow[] {
  const rows = recentStmt.all({ limit }) as any[];
  return rows.map(toRow);
}

export interface SlowOperationCounts {
  total: number;
  timeouts: number;
  errors: number;
}

/** Counts of slow-op rows recorded since `sinceMs` ago. */
export function getSlowOperationCounts(sinceMs: number): SlowOperationCounts {
  const since = new Date(Date.now() - sinceMs).toISOString();
  const row = countSinceStmt.get({ since }) as any;
  return {
    total: row?.total ?? 0,
    timeouts: row?.timeouts ?? 0,
    errors: row?.errors ?? 0,
  };
}

/** Drop rows older than `retentionDays`. Returns the number of rows removed. */
export function pruneOldSlowOperations(retentionDays: number): number {
  assertRetentionDays(retentionDays);
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  return pruneStmt.run({ cutoff }).changes;
}
