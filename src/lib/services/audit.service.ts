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
  countAuditLogs as dbCountAuditLogs,
  getAuditLogRow as dbGetAuditLogRow,
  auditLogExtent,
  getAuditedDns,
  getDnSteps,
  pruneAuditLogs as dbPruneAuditLogs,
  type AuditLogRow,
  type AuditLogQuery,
} from '../db/sqlite';
import { rdnValue } from '../utils/dn-helpers';
import { DnTimeline, dnKey } from './object-history';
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
  | 'groups_cloned'
  /** Rules that administrators set in AD Manager itself. `objectName` says which, `changes` holds the values. */
  | 'settings_modified';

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
  /** Why, as the person typed it. */
  reason?: string;
  /** Of a membership change. */
  group?: { dn: string; name: string };
  /** Of a membership change. */
  member?: { dn: string; name: string };
  /** Of a move. */
  newDn?: string;
  /** Where the object is now, when this app has moved or renamed it since. null: it was deleted since. */
  currentDn?: string | null;
  /** Of a policy link: the OU or domain. */
  linkedTo?: { dn: string; name: string };
  /** Of a copy of group memberships. */
  copiedFrom?: { dn: string; name: string };
}

export interface AuditLogFilter {
  startDate?: Date;
  endDate?: Date;
  action?: string | string[];
  objectType?: string | string[];
  severity?: string | string[];
  /** Part of the name of the person. */
  performedBy?: string;
  /** Events about one object, also as the group, the member or the new place. */
  history?: ObjectHistory;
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

/** The second object of an event in the words of that event. */
function relatedObjects(row: AuditLogRow): Pick<AuditLogEntry, 'group' | 'member' | 'newDn' | 'linkedTo' | 'copiedFrom'> {
  if (!row.relatedDn) return {};
  const related = { dn: row.relatedDn, name: rdnValue(row.relatedDn) };
  if (row.action === 'groups_cloned') return { copiedFrom: related };
  if (row.objectType === 'gpo') return { linkedTo: related };
  if (!row.action.startsWith('group_member_')) return { newDn: row.relatedDn };
  const object = { dn: row.objectDn ?? '', name: row.objectName };
  return row.objectType === 'group' ? { group: object, member: related } : { group: related, member: object };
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
    reason: metadata?.reason,
    ...relatedObjects(row),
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
    /** The second object of the event: the group or member, the new DN, the OU of a policy link, or the source of a copy. */
    relatedDn?: string;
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
      relatedDn: options.relatedDn ?? null,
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

let known: { rows: number; lastId: number; timeline: DnTimeline } | undefined;

/**
 * The names in the log as it is now. Reading all of them is slow in a large log,
 * so they stay in memory and only new rows are read. Rows never change and ids
 * are not used twice, so the counts show every deletion, also by another process.
 */
export function dnTimeline(): DnTimeline {
  const { rows, lastId, added } = auditLogExtent(known?.lastId ?? 0);
  const isComplete = !!known && rows - added === known.rows &&
    (added === 0 || known.timeline.add(getDnSteps(known.lastId, lastId)));
  const timeline = isComplete ? known!.timeline : new DnTimeline(getDnSteps(0, lastId));
  known = { rows, lastId, timeline };
  return timeline;
}

/** What the log and the directory know under all DNs of one object. */
export interface ObjectHistory {
  /** For the log, in the spellings that it holds. */
  objects: NonNullable<AuditLogQuery['objects']>;
  /** For a change that comes from the directory. */
  includes: (dn: string, timestamp: string) => boolean;
}

export function objectHistory(dn: string): ObjectHistory {
  const periods = dnTimeline().history(dn).map((period) => ({ ...period, key: dnKey(period.dn) }));
  const spellings = Map.groupBy(getAuditedDns(), dnKey);
  return {
    objects: periods.map(({ dn: name, key, since, until }) => ({ dns: spellings.get(key) ?? [name], since, until })),
    includes: (other, timestamp) => {
      const key = dnKey(other);
      return periods.some((period) =>
        period.key === key && (!period.since || timestamp >= period.since) && (!period.until || timestamp <= period.until));
    },
  };
}

/** Add `currentDn` to events whose object has another DN now. */
export function withCurrentDns(entries: AuditLogEntry[]): AuditLogEntry[] {
  const timeline = dnTimeline();
  return entries.map((entry) => {
    const dn = (entry.success && entry.newDn) || entry.objectDn;
    if (!dn) return entry;
    const currentDn = timeline.currentDn(dn, entry);
    return currentDn === entry.objectDn ? entry : { ...entry, currentDn };
  });
}

function toQuery(filter: AuditLogFilter): AuditLogQuery {
  const { startDate, endDate, action, objectType, severity, history, ...rest } = filter;
  const list = (value: string | string[] | undefined) => (value === undefined ? undefined : [value].flat());
  return {
    ...rest,
    objects: history?.objects,
    action: list(action),
    objectType: list(objectType),
    severity: list(severity),
    startDate: startDate?.toISOString(),
    endDate: endDate?.toISOString(),
  };
}

/** Entries of the app's own log that match, newest first. */
export function readAuditLogs(filter: AuditLogFilter, limit: number, offset = 0): AuditLogEntry[] {
  return dbQueryAuditLogs(toQuery(filter), limit, offset).map(rowToEntry);
}

export function countAuditLogs(filter: AuditLogFilter): number {
  return dbCountAuditLogs(toQuery(filter));
}

/**
 * Get audit logs with filtering and pagination
 */
export async function getAuditLogs(
  filter: AuditLogFilter = {},
  page = 1,
  pageSize = 50
): Promise<PaginatedAuditLogs> {
  const total = countAuditLogs(filter);
  return {
    items: readAuditLogs(filter, pageSize, (page - 1) * pageSize),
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
  if (!/^\d{1,15}$/.test(id)) return null;
  const row = dbGetAuditLogRow(Number(id));
  return row ? withCurrentDns([rowToEntry(row)])[0] : null;
}

/**
 * Enforce retention. Returns the number of pruned rows.
 * Run periodically via instrumentation.ts.
 */
export async function clearOldAuditLogs(daysToKeep: number): Promise<number> {
  return dbPruneAuditLogs(daysToKeep);
}
