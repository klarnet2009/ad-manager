/**
 * Audit Service
 *
 * Entries are persisted to SQLite (`audit_log`) and filtered with indexed SQL,
 * so the audit page works at directory-sized volumes. A daily prune task
 * (src/lib/runtime/node-runtime.ts) enforces AuditLogConfig.retentionDays.
 */

import dbInstance, {
  insertAuditLog as dbInsertAuditLog,
  queryAuditLogs as dbQueryAuditLogs,
  getAuditLogRow as dbGetAuditLogRow,
  pruneAuditLogs as dbPruneAuditLogs,
  type AuditLogRow,
  type AuditLogQuery,
} from '../db/sqlite';
import { requestContext } from '../utils/request-context';

// Caller-supplied `details` is free-form text and can be as large as a full
// JSON error dump. The cap keeps one runaway caller from bloating SQLite.
const DETAILS_MAX_LENGTH = 4096;
const DETAILS_TRUNCATION_SUFFIX = '… [truncated]';

function capDetails(details: string | undefined | null): string | null {
  if (details == null) return null;
  if (details.length <= DETAILS_MAX_LENGTH) return details;
  return details.slice(0, DETAILS_MAX_LENGTH - DETAILS_TRUNCATION_SUFFIX.length) + DETAILS_TRUNCATION_SUFFIX;
}

export type AuditAction =
  | 'login'
  | 'logout'
  | 'login_failed'
  | 'login_success'
  | 'account_locked'
  | 'session_invalid'
  | 'user_created'
  | 'user_modified'
  | 'user_deleted'
  | 'user_enabled'
  | 'user_disabled'
  | 'user_password_reset'
  | 'user_password_changed'
  | 'user_unlocked'
  | 'group_created'
  | 'group_modified'
  | 'group_deleted'
  | 'group_member_added'
  | 'group_member_removed'
  | 'computer_created'
  | 'computer_modified'
  | 'computer_deleted'
  | 'computer_enabled'
  | 'computer_disabled'
  | 'ou_created'
  | 'ou_modified'
  | 'ou_deleted'
  | 'ou_moved'
  | 'object_moved'
  | 'gpo_created'
  | 'gpo_modified'
  | 'gpo_deleted'
  | 'gpo_linked'
  | 'gpo_unlinked'
  | 'gpo_link_modified'
  | 'bulk_operation'
  | 'export'
  | 'import'
  | 'groups_cloned';

export type AuditObjectType = 'user' | 'group' | 'computer' | 'ou' | 'gpo' | 'system' | 'bulk';
export type AuditSeverity = 'info' | 'warning' | 'error' | 'critical';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: AuditAction;
  objectType: AuditObjectType;
  objectDn?: string;
  objectName: string;
  performedBy: string;
  performedByDn?: string;
  severity: AuditSeverity;
  details?: string;
  changes?: Record<string, { old: any; new: any }>;
  success: boolean;
  errorMessage?: string;
  ipAddress?: string;
  userAgent?: string;
  sessionId?: string;
}

export interface AuditLogFilter {
  startDate?: Date;
  endDate?: Date;
  action?: AuditAction | AuditAction[];
  objectType?: AuditObjectType | AuditObjectType[];
  severity?: AuditSeverity | AuditSeverity[];
  performedBy?: string;
  objectName?: string;
  success?: boolean;
  search?: string;
}

export interface PaginatedAuditLogs {
  items: AuditLogEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * The name recorded for a person. The logon name comes first, because people
 * can change their own display name.
 */
export function auditActor(user: { samAccountName: string; displayName?: string }): string {
  const { samAccountName, displayName } = user;
  return !displayName || displayName === samAccountName ? samAccountName : `${samAccountName} (${displayName})`;
}

/**
 * Determine severity based on action
 */
function determineSeverity(action: AuditAction, success: boolean): AuditSeverity {
  if (!success) {
    if (action === 'account_locked') return 'critical';
    if (action === 'login_failed' || action === 'session_invalid') return 'warning';
    return 'error';
  }

  switch (action) {
    case 'account_locked':
      return 'critical';

    case 'session_invalid':
    case 'user_deleted':
    case 'group_deleted':
    case 'computer_deleted':
    case 'ou_deleted':
      return 'warning';

    case 'user_password_reset':
    case 'user_password_changed':
    case 'user_unlocked':
    case 'group_member_removed':
      return 'warning';

    case 'bulk_operation':
      return 'warning';

    default:
      return 'info';
  }
}

function rowToEntry(row: AuditLogRow): AuditLogEntry {
  let metadata: Record<string, any> | null = null;
  if (row.metadata) {
    try { metadata = JSON.parse(row.metadata); } catch { metadata = null; }
  }
  return {
    id: String(row.id),
    timestamp: row.timestamp,
    action: row.action as AuditAction,
    objectType: row.objectType as AuditObjectType,
    objectDn: row.objectDn ?? undefined,
    objectName: row.objectName,
    performedBy: row.performedBy,
    performedByDn: row.performedByDn ?? undefined,
    severity: row.severity as AuditSeverity,
    details: row.details ?? undefined,
    changes: metadata?.changes,
    success: row.success === 1,
    errorMessage: row.errorMessage ?? undefined,
    ipAddress: row.ipAddress ?? undefined,
    userAgent: row.userAgent ?? undefined,
    sessionId: metadata?.sessionId,
  };
}

/**
 * Log an audit event
 */
export async function logAuditEvent(
  action: AuditAction,
  objectType: AuditObjectType,
  objectName: string,
  performedBy: string,
  options: {
    objectDn?: string;
    performedByDn?: string;
    details?: string;
    reason?: string;
    changes?: Record<string, { old: any; new: any }>;
    success?: boolean;
    errorMessage?: string;
    ipAddress?: string;
    userAgent?: string;
    sessionId?: string;
    severity?: AuditSeverity;
  } = {}
): Promise<AuditLogEntry> {
  const success = options.success !== false;
  const severity = options.severity || determineSeverity(action, success);
  const timestamp = new Date().toISOString();

  // When a route handler did not pass the user and so
  // passes the default `'System'`, prefer the AsyncLocalStorage value set with
  // the verified session. Daemon/system jobs that genuinely have no user (retention
  // prune, etc.) run outside any request continuation, so there is no context
  // and the explicit `'System'` is preserved.
  const context = requestContext.getStore();
  let effectivePerformedBy = performedBy;
  if (performedBy === 'System') {
    if (context?.performedBy) {
      effectivePerformedBy = context.performedBy;
    }
  }
  const ipAddress = options.ipAddress ?? context?.ipAddress;
  const performedByDn = options.performedByDn ??
    (effectivePerformedBy === context?.performedBy ? context?.performedByDn : undefined);

  // Truncate at the write boundary.
  const cappedDetails = capDetails(options.details);

  // Stash sessionId + changes in the JSON metadata column so the schema stays
  // narrow but we don't lose richer fields.
  const metadata: Record<string, unknown> = {};
  if (options.changes) metadata.changes = options.changes;
  if (options.sessionId) metadata.sessionId = options.sessionId;
  if (options.reason) metadata.reason = options.reason;

  let id = '0';
  try {
    const rowId = dbInsertAuditLog({
      timestamp,
      action,
      objectType,
      objectDn: options.objectDn ?? null,
      objectName,
      performedBy: effectivePerformedBy,
      performedByDn: performedByDn ?? null,
      details: cappedDetails,
      ipAddress: ipAddress ?? null,
      userAgent: options.userAgent ?? null,
      severity,
      success,
      errorMessage: options.errorMessage ?? null,
      metadata: Object.keys(metadata).length ? metadata : null,
    });
    id = String(rowId);
  } catch (err) {
    // Never let an audit-write failure break the caller's mutation. Just log
    // it loudly so ops can see the gap.
    console.error('[AUDIT] Failed to persist audit row:', err);
  }

  const line = `[AUDIT] ${timestamp} | ${action} | ${objectType} | ${objectName} | ${effectivePerformedBy} | ${success ? 'SUCCESS' : 'FAILED'}`;
  // Names come from the directory. Without control characters each event stays on one line.
  console.log(line.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' '));

  return {
    id,
    timestamp,
    action,
    objectType,
    objectDn: options.objectDn,
    objectName,
    performedBy: effectivePerformedBy,
    performedByDn,
    severity,
    details: cappedDetails ?? undefined,
    changes: options.changes,
    success,
    errorMessage: options.errorMessage,
    ipAddress,
    userAgent: options.userAgent,
    sessionId: options.sessionId,
  };
}

/**
 * Close the embedded SQLite handle, so that shutdown can flush WAL and release
 * the file lock cleanly before exit. Idempotent: if the handle is already
 * closed better-sqlite3 throws, which we swallow.
 */
export function closeAuditDb(): void {
  try {
    if (dbInstance.open) {
      dbInstance.close();
    }
  } catch (err) {
    console.error('[SHUTDOWN] Failed to close SQLite cleanly:', err);
  }
}

function normalizeFilter(filter: AuditLogFilter): AuditLogQuery {
  // The filter type accepts arrays for action/objectType/severity; the SQL
  // layer is one-value-only for simplicity. For arrays we'd run the query
  // multiple times and merge — current callers always pass a single value,
  // so we keep the contract narrow.
  const oneOf = <T>(v: T | T[] | undefined): T | undefined =>
    Array.isArray(v) ? v[0] : v;
  return {
    action: oneOf(filter.action) as string | undefined,
    objectType: oneOf(filter.objectType) as string | undefined,
    severity: oneOf(filter.severity) as string | undefined,
    performedBy: filter.performedBy,
    startDate: filter.startDate?.toISOString(),
    endDate: filter.endDate?.toISOString(),
    search: filter.search ?? filter.objectName,
    successOnly: filter.success === true,
    failuresOnly: filter.success === false,
  };
}

/**
 * Get audit logs with filtering and pagination
 */
export async function getAuditLogs(
  filter: AuditLogFilter = {},
  page = 1,
  pageSize = 50
): Promise<PaginatedAuditLogs> {
  const q = normalizeFilter(filter);
  const { items: rows, total } = dbQueryAuditLogs(q, page, pageSize);
  const items = rows.map(rowToEntry);
  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/**
 * Get audit log by ID
 */
export async function getAuditLogById(id: string): Promise<AuditLogEntry | null> {
  const numericId = parseInt(id, 10);
  if (!Number.isFinite(numericId)) return null;
  const row = dbGetAuditLogRow(numericId);
  return row ? rowToEntry(row) : null;
}

/**
 * Get audit statistics
 *
 * Implemented in JS over a SELECT-everything-newer-than-cutoff query.
 * Fine for the SQLite single-machine deployment we target; if rows grow
 * past O(100k) replace with GROUP BY queries.
 */
export async function getAuditStats(days = 7): Promise<{
  total: number;
  successful: number;
  failed: number;
  byAction: Record<string, number>;
  byObjectType: Record<string, number>;
  bySeverity: Record<string, number>;
  byDay: { date: string; count: number }[];
}> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  // Pull rows from the SQL store. Capping at 50k is a sanity guard — at
  // 50k we're already deep into "this needs aggregation in SQL" territory.
  const { items: rows } = dbQueryAuditLogs(
    { startDate: startDate.toISOString() },
    1,
    50_000,
  );

  const byAction: Record<string, number> = {};
  const byObjectType: Record<string, number> = {};
  const bySeverity: Record<string, number> = {};
  const byDayMap: Record<string, number> = {};

  let successful = 0;
  let failed = 0;

  for (const log of rows) {
    if (log.success === 1) successful++;
    else failed++;
    byAction[log.action] = (byAction[log.action] || 0) + 1;
    byObjectType[log.objectType] = (byObjectType[log.objectType] || 0) + 1;
    bySeverity[log.severity] = (bySeverity[log.severity] || 0) + 1;
    const day = log.timestamp.split('T')[0];
    byDayMap[day] = (byDayMap[day] || 0) + 1;
  }

  const byDay = Object.entries(byDayMap)
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    total: rows.length,
    successful,
    failed,
    byAction,
    byObjectType,
    bySeverity,
    byDay,
  };
}

/**
 * Enforce retention. Returns the number of pruned rows.
 * Run periodically via instrumentation.ts.
 */
export async function clearOldAuditLogs(daysToKeep = 90): Promise<number> {
  return dbPruneAuditLogs(daysToKeep);
}

/**
 * Initialize audit service with demo data. A no-op, since entries are
 * persisted in SQLite; kept as a stub for existing callers.
 */
export function initializeDemoAuditLogs(): void {
  // intentionally no-op
}
