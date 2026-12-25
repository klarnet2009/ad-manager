import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { resolveDataDir } from '../utils/env-writer';
import { assertRetentionDays } from '../config/retention';
import { migrate } from './schema';

// Try to create the data directory; if creation fails (permissions,
// read-only FS), we log a clear message instead of letting better-sqlite3 throw
// an opaque SQLITE_CANTOPEN that's hard to diagnose from container logs.
const dataDir = resolveDataDir();
// `next build` loads this module too. A file created then would be copied into the image.
const isBuild = process.env.NEXT_PHASE === 'phase-production-build';
try {
  if (!isBuild && !fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  // Sanity-write to surface permission problems early with a useful message.
  if (!isBuild) fs.accessSync(dataDir, fs.constants.W_OK);
} catch (err) {
  console.error(
    `[sqlite] cannot write to data directory ${dataDir}. ` +
    `Set DATA_DIR to a writable absolute path, or chown the volume to the ` +
    `container user (nextjs:1001 in the official image). Original error:`,
    err,
  );
  // Let better-sqlite3 throw the underlying SQLITE_CANTOPEN — we just want
  // the friendlier message to land in the logs first.
}

const dbPath = isBuild ? ':memory:' : path.join(/* turbopackIgnore: true */ dataDir, 'ad_manager.db');
const db = new Database(dbPath, {
  // verbose: console.log
});

// Lock the SQLite file down to 0600 (owner read/write only).
// The DB contains passkey private metadata, revoked-JTI lists, and the audit
// log — none of which should be readable by other users on the host. Wrapped
// in try/catch because some platforms (Windows hosts via Docker Desktop,
// mounted NFS volumes, certain PaaS layouts) don't honour chmod on the file;
// logging a warning is much better than crashing the app over a perms quirk.
try {
  if (!isBuild) fs.chmodSync(dbPath, 0o600);
} catch (err) {
  console.warn(
    `[sqlite] could not chmod 0600 ${dbPath} — host filesystem may not honour POSIX permissions ` +
    `(common on Docker Desktop / NFS / certain PaaS bind mounts). Ensure the underlying volume is ` +
    `not world-readable. Original error:`,
    err instanceof Error ? err.message : err,
  );
}

// Enable WAL mode for better concurrent performance
db.pragma('journal_mode = WAL');
// NORMAL is safe under WAL: a crash loses at most the last
// few ms of transactions, which is acceptable for audit-log + rate-limit data
// and noticeably faster than the default FULL under request-path load.
db.pragma('synchronous = NORMAL');

migrate(db, isBuild ? null : dbPath);

// SQLite itself folds only the letters A to Z.
db.function('lower_u', { deterministic: true }, (text: unknown) => (typeof text === 'string' ? text.toLowerCase() : text));

export interface PasskeyRecord {
  id: string; // Base64URL-encoded credential ID
  userId: string; // sAMAccountName
  webAuthnUserId: string; // Internal random ID for FIDO
  credentialPublicKey: Uint8Array;
  counter: number;
  transports: string | null; // JSON string e.g. '["internal", "hybrid"]'
  credentialDeviceType: string;
  credentialBackedUp: number; // 0 or 1
  createdAt: string;
  lastUsedAt: string | null;
  aaguid: string | null; // authenticator AAGUID (UUID string)
  providerName: string | null; // human-readable provider name resolved at registration
  accountSid: string | null; // null for passkeys registered before the SID was stored
}

// --- Passkey Database Operations ---

/** Passkeys of an AD account, with those stored under its name before the SID was recorded. */
export function getUserPasskeys(accountSid: string, userId: string): PasskeyRecord[] {
  const stmt = db.prepare('SELECT * FROM passkeys WHERE accountSid = ? OR (accountSid IS NULL AND userId = ?)');
  return stmt.all(accountSid, userId) as PasskeyRecord[];
}

export function getPasskeyById(id: string): PasskeyRecord | undefined {
  const stmt = db.prepare('SELECT * FROM passkeys WHERE id = ?');
  return stmt.get(id) as PasskeyRecord | undefined;
}

/** Registration time in ms. SQLite stores UTC without a zone, which Date.parse would read as local time. */
export function passkeyRegisteredAt(passkey: PasskeyRecord): number {
  return Date.parse(`${passkey.createdAt.replace(' ', 'T')}Z`);
}

export function savePasskey(
  passkey: Omit<PasskeyRecord, 'createdAt' | 'lastUsedAt' | 'aaguid' | 'providerName'> & {
    aaguid?: string | null;
    providerName?: string | null;
  },
): void {
  const stmt = db.prepare(`
    INSERT INTO passkeys (
      id, userId, webAuthnUserId, credentialPublicKey, counter,
      transports, credentialDeviceType, credentialBackedUp, aaguid, providerName, accountSid
    ) VALUES (
      @id, @userId, @webAuthnUserId, @credentialPublicKey, @counter,
      @transports, @credentialDeviceType, @credentialBackedUp, @aaguid, @providerName, @accountSid
    )
  `);
  stmt.run({
    ...passkey,
    aaguid: passkey.aaguid ?? null,
    providerName: passkey.providerName ?? null,
  });
}

export function updatePasskeyCounter(id: string, newCounter: number): void {
  const stmt = db.prepare('UPDATE passkeys SET counter = ?, lastUsedAt = CURRENT_TIMESTAMP WHERE id = ?');
  stmt.run(newCounter, id);
}

export function renamePasskey(id: string, name: string): void {
  db.prepare('UPDATE passkeys SET providerName = ? WHERE id = ?').run(name, id);
}

export function deletePasskey(id: string): void {
  const stmt = db.prepare('DELETE FROM passkeys WHERE id = ?');
  stmt.run(id);
}

// Normalise an IP address: strip ports and map IPv6 loopback variants to a
// canonical form so that ::1 and 127.0.0.1 compare as equal on localhost.
function normalizeIP(ip: string): string {
  // [::1]:port  →  ::1
  if (ip.startsWith('[')) {
    return ip.slice(1, ip.indexOf(']'));
  }
  // 192.168.1.1:port  →  192.168.1.1
  const ipv4 = ip.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/);
  if (ipv4) return ipv4[1];
  // bare IPv6 (no brackets, no port) — return as-is
  return ip;
}

// Localhost addresses are all equivalent (IPv4 / IPv6 / mapped).
const LOCALHOST = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export type WebAuthnUV = 'required' | 'preferred' | 'discouraged';

export function saveChallenge(
  key: string,
  challenge: string,
  userId?: string,
  ipAddress?: string,
  userVerification?: WebAuthnUV,
  sessionToken?: string,
  userAgent?: string,
  expiresInMs: number = 10 * 60 * 1000,
) {
  const expires = Date.now() + expiresInMs;
  db.prepare(`
    INSERT OR REPLACE INTO webauthn_challenges (key, challenge, userId, ipAddress, expires, userVerification, sessionToken, userAgent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    key,
    challenge,
    userId ?? null,
    ipAddress ?? null,
    expires,
    userVerification ?? null,
    sessionToken ?? null,
    userAgent ?? null,
  );
}

export function getChallenge(key: string): {
  challenge: string;
  userId?: string;
  ipAddress?: string;
  userVerification?: WebAuthnUV;
  sessionToken?: string;
  userAgent?: string;
} | undefined {
  // Prune expired rows opportunistically
  db.prepare('DELETE FROM webauthn_challenges WHERE expires < ?').run(Date.now());

  const row = db.prepare(
    'SELECT challenge, userId, ipAddress, userVerification, sessionToken, userAgent FROM webauthn_challenges WHERE key = ? AND expires > ?'
  ).get(key, Date.now()) as {
    challenge: string;
    userId: string | null;
    ipAddress: string | null;
    userVerification: WebAuthnUV | null;
    sessionToken: string | null;
    userAgent: string | null;
  } | undefined;

  if (!row) return undefined;
  return {
    challenge: row.challenge,
    userId: row.userId ?? undefined,
    ipAddress: row.ipAddress ?? undefined,
    userVerification: row.userVerification ?? undefined,
    sessionToken: row.sessionToken ?? undefined,
    userAgent: row.userAgent ?? undefined,
  };
}

/**
 * Validate that the challenge was created from the same IP address.
 * Returns true if IP matches, if no IP was stored, or if both IPs are
 * localhost variants (handles IPv4 ↔ IPv6 loopback on dev machines).
 */
export function validateChallengeIP(key: string, clientIP: string): boolean {
  const row = db.prepare(
    'SELECT ipAddress FROM webauthn_challenges WHERE key = ?'
  ).get(key) as { ipAddress: string | null } | undefined;

  if (!row) return false;
  if (!row.ipAddress) return true;

  const stored = normalizeIP(row.ipAddress);
  const client = normalizeIP(clientIP);

  if (stored === client) return true;
  // Allow any combination of localhost addresses
  return LOCALHOST.has(stored) && LOCALHOST.has(client);
}

export function clearChallenge(key: string): void {
  db.prepare('DELETE FROM webauthn_challenges WHERE key = ?').run(key);
}


export function getAppSetting(key: string, defaultValue: string): string {
  try {
    const stmt = db.prepare('SELECT value FROM app_settings WHERE key = ?');
    const row = stmt.get(key) as { value: string } | undefined;
    return row ? row.value : defaultValue;
  } catch (err) {
    console.error(`Failed to get app setting ${key}:`, err);
    return defaultValue;
  }
}

/** Save settings that belong together: all of them or none. */
export function setAppSettings(values: Record<string, string>): void {
  const stmt = db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  db.transaction(() => {
    for (const [key, value] of Object.entries(values)) stmt.run(key, value);
  })();
}

// ============================================================================
// Revoked JWT id (JTI) store. Persisted so that logout and revocation survive
// container restarts.
// ============================================================================

export function revokeJti(jti: string, expiresAtMs: number): void {
  // INSERT OR REPLACE — re-revoking the same JTI is a no-op.
  const stmt = db.prepare(
    'INSERT OR REPLACE INTO revoked_tokens (jti, expiresAt, revokedAt) VALUES (?, ?, ?)',
  );
  stmt.run(jti, expiresAtMs, Date.now());
}

export function isJtiRevoked(jti: string): boolean {
  const stmt = db.prepare('SELECT expiresAt FROM revoked_tokens WHERE jti = ?');
  const row = stmt.get(jti) as { expiresAt: number } | undefined;
  if (!row) return false;
  // If the entry is past its natural expiry we treat it as expired (caller is
  // free to GC it later); the JWT itself would also be rejected by jose.
  return row.expiresAt > Date.now();
}

export function pruneExpiredRevokedJtis(): number {
  const stmt = db.prepare('DELETE FROM revoked_tokens WHERE expiresAt <= ?');
  return stmt.run(Date.now()).changes;
}

export function getRevokedJtiCount(): number {
  const row = db.prepare('SELECT COUNT(*) as n FROM revoked_tokens').get() as { n: number };
  return row.n;
}

// ============================================================================
// Persistent audit log. Stored in SQLite so that history survives restarts and
// retention can be enforced.
// ============================================================================

export interface AuditLogRow {
  id: number;
  timestamp: string;
  action: string;
  objectType: string;
  objectDn: string | null;
  objectName: string;
  performedBy: string;
  performedByDn: string | null;
  details: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  severity: string;
  success: number;
  errorMessage: string | null;
  metadata: string | null;
  relatedDn: string | null;
}

export interface AuditLogInsert {
  timestamp: string;
  action: string;
  objectType: string;
  objectDn?: string | null;
  objectName: string;
  performedBy: string;
  performedByDn?: string | null;
  details?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  severity: string;
  success: boolean;
  errorMessage?: string | null;
  metadata?: Record<string, unknown> | null;
  /** The second object of the event, see schema.ts. */
  relatedDn?: string | null;
}

export function insertAuditLog(entry: AuditLogInsert): number {
  const stmt = db.prepare(`
    INSERT INTO audit_log (
      timestamp, action, objectType, objectDn, objectName,
      performedBy, performedByDn, details, ipAddress, userAgent,
      severity, success, errorMessage, metadata, relatedDn
    ) VALUES (
      @timestamp, @action, @objectType, @objectDn, @objectName,
      @performedBy, @performedByDn, @details, @ipAddress, @userAgent,
      @severity, @success, @errorMessage, @metadata, @relatedDn
    )
  `);
  const info = stmt.run({
    timestamp: entry.timestamp,
    action: entry.action,
    objectType: entry.objectType,
    objectDn: entry.objectDn ?? null,
    objectName: entry.objectName,
    performedBy: entry.performedBy,
    performedByDn: entry.performedByDn ?? null,
    details: entry.details ?? null,
    ipAddress: entry.ipAddress ?? null,
    userAgent: entry.userAgent ?? null,
    severity: entry.severity,
    success: entry.success ? 1 : 0,
    errorMessage: entry.errorMessage ?? null,
    metadata: entry.metadata ? JSON.stringify(entry.metadata) : null,
    relatedDn: entry.relatedDn ?? null,
  });
  return Number(info.lastInsertRowid);
}

export interface AuditLogQuery {
  action?: string[];
  objectType?: string[];
  severity?: string[];
  /** Part of the name of the person. */
  performedBy?: string;
  startDate?: string;
  endDate?: string;
  /** Events that name one of these DNs as the first or second object, each only within its time. */
  objects?: { dns: string[]; since?: string; until?: string }[];
  /** Part of a name, a DN or the details. */
  search?: string;
  success?: boolean;
}

function buildAuditWhere(q: AuditLogQuery): { where: string; params: Record<string, unknown> } {
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};
  for (const column of ['action', 'objectType', 'severity'] as const) {
    const values = q[column];
    if (!values?.length) continue;
    clauses.push(`${column} IN (${values.map((_, i) => `@${column}${i}`).join(', ')})`);
    values.forEach((value, i) => { params[`${column}${i}`] = value; });
  }
  const contains = (columns: string[], name: string, value: string) => {
    const text = value.toLowerCase();
    params[name] = text;
    const exact = `(${columns.map((column) => `instr(lower_u(${column}), @${name}) > 0`).join(' OR ')})`;
    if (/[^\x01-\x7f]/.test(text)) return exact;
    // lower_u calls JavaScript for each value, which is slow for a whole log. LIKE is
    // not, and with the letters A to Z it misses only two capitals of other alphabets.
    params[`${name}Like`] = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    const like = columns.map((column) => `${column} LIKE @${name}Like ESCAPE '\\'`);
    const missed = [['i', '\u0130'], ['k', '\u212a']]
      .filter(([small]) => text.includes(small))
      .map(([, capital]) => `(instr(concat_ws('', ${columns.join(', ')}), '${capital}') > 0 AND ${exact})`);
    return `(${[...like, ...missed].join(' OR ')})`;
  };
  if (q.performedBy) clauses.push(contains(['performedBy'], 'performedBy', q.performedBy));
  if (q.startDate) { clauses.push('timestamp >= @startDate'); params.startDate = q.startDate; }
  if (q.endDate) { clauses.push('timestamp <= @endDate'); params.endDate = q.endDate; }
  if (q.objects) {
    const periods = q.objects.map(({ dns, since, until }, i) => {
      const names = dns.map((dn, j) => { params[`dn${i}_${j}`] = dn; return `@dn${i}_${j}`; }).join(', ');
      const limits = [`(objectDn COLLATE NOCASE IN (${names}) OR relatedDn COLLATE NOCASE IN (${names}))`];
      if (since) { limits.push(`timestamp >= @since${i}`); params[`since${i}`] = since; }
      if (until) { limits.push(`timestamp <= @until${i}`); params[`until${i}`] = until; }
      return `(${limits.join(' AND ')})`;
    });
    clauses.push(`(${periods.join(' OR ')})`);
  }
  if (q.success !== undefined) { clauses.push('success = @success'); params.success = q.success ? 1 : 0; }
  if (q.search) clauses.push(contains(['objectName', 'performedBy', 'details', 'objectDn', 'relatedDn'], 'search', q.search));
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

/** Newest first. */
export function queryAuditLogs(q: AuditLogQuery, limit: number, offset = 0): AuditLogRow[] {
  const { where, params } = buildAuditWhere(q);
  return db.prepare(`
    SELECT * FROM audit_log ${where}
    ORDER BY timestamp DESC, id DESC
    LIMIT @limit OFFSET @offset
  `).all({ ...params, limit, offset }) as AuditLogRow[];
}

export function countAuditLogs(q: AuditLogQuery): number {
  const { where, params } = buildAuditWhere(q);
  return (db.prepare(`SELECT COUNT(*) as n FROM audit_log ${where}`).get(params) as { n: number }).n;
}

/**
 * The DNs of successful changes between two times. A sign-in or an export names
 * an object too, but it does not explain a change of that object.
 */
export function auditedDnsBetween(from: string, to: string): { id: string; timestamp: string; dn: string }[] {
  const rows = db
    .prepare('SELECT id, timestamp, objectDn, relatedDn FROM audit_log WHERE success = 1 AND timestamp BETWEEN ? AND ? AND action NOT IN (\'export\', \'login\', \'login_success\', \'logout\')')
    .all(from, to) as Pick<AuditLogRow, 'id' | 'timestamp' | 'objectDn' | 'relatedDn'>[];
  return rows.flatMap(({ id, timestamp, objectDn, relatedDn }) =>
    [objectDn, relatedDn].filter((dn): dn is string => !!dn).map((dn) => ({ id: String(id), timestamp, dn })));
}

/** The number of rows and the highest id, and how many rows came after `id`. Fast at any size. */
export function auditLogExtent(id: number): { rows: number; lastId: number; added: number } {
  return db.prepare(`
    SELECT (SELECT COUNT(*) FROM audit_log) AS rows,
      (SELECT COALESCE(MAX(id), 0) FROM audit_log) AS lastId,
      (SELECT COUNT(*) FROM audit_log WHERE id > ?) AS added
  `).get(id) as { rows: number; lastId: number; added: number };
}

/**
 * Successful changes that gave an object its DN or took it away, oldest first: created, moved, renamed, deleted.
 * Only rows after the id `after`, up to and with the id `last`.
 */
export function getDnSteps(after: number, last: number): { id: number; at: string; from?: string; to?: string }[] {
  // A row with a second DN is a move or a rename, unless it is about a group, a policy or a copy (see relatedObjects in audit.service.ts).
  const rows = db.prepare(`
    SELECT id, timestamp, action, objectDn, relatedDn FROM audit_log
    WHERE id > ? AND id <= ? AND success = 1 AND objectDn IS NOT NULL AND (
      action GLOB '*_created' OR action GLOB '*_deleted'
      OR (relatedDn IS NOT NULL AND objectType <> 'gpo' AND action <> 'groups_cloned' AND action NOT GLOB 'group_member_*')
    )
    ORDER BY +timestamp, id -- the plus keeps SQLite on the range of ids
  `).all(after, last) as Pick<AuditLogRow, 'id' | 'timestamp' | 'action' | 'objectDn' | 'relatedDn'>[];
  return rows.map(({ id, timestamp, action, objectDn, relatedDn }) => ({
    id,
    at: timestamp,
    ...(!action.endsWith('_created') && { from: objectDn! }),
    ...(!action.endsWith('_deleted') && { to: action.endsWith('_created') ? objectDn! : relatedDn! }),
  }));
}

/** Every DN in the log, as it was written. */
export function getAuditedDns(): string[] {
  return db
    .prepare('SELECT objectDn FROM audit_log WHERE objectDn IS NOT NULL UNION SELECT relatedDn FROM audit_log WHERE relatedDn IS NOT NULL')
    .pluck()
    .all() as string[];
}

export function getAuditLogRow(id: number): AuditLogRow | undefined {
  return db.prepare('SELECT * FROM audit_log WHERE id = ?').get(id) as AuditLogRow | undefined;
}

/**
 * Retention enforcement. Deletes audit rows older than `daysToKeep`.
 * Returns the number of rows pruned. Caller should run this on a daily timer.
 */
export function pruneAuditLogs(daysToKeep: number): number {
  assertRetentionDays(daysToKeep);
  const cutoff = new Date(Date.now() - daysToKeep * 24 * 60 * 60 * 1000).toISOString();
  return db.prepare('DELETE FROM audit_log WHERE timestamp < ?').run(cutoff).changes;
}

// Do not re-export the rate-limit helpers from here. `./rate-limit` imports
// `db` from this module, and under Turbopack that cycle leaves `db` in its
// temporal dead zone ("Cannot access ... before initialization") and breaks
// production builds. Import them from `./rate-limit` directly.

export default db;

// ============================================================================
// Break-glass local administrator accounts. Password hashing
// and verification live in local-user.service.ts (pure crypto, unit-tested
// without a database); this module only persists the resulting hashes.
// ============================================================================

export interface LocalUserRow {
  username: string;
  passwordHash: string;
  displayName: string | null;
  createdAt: string;
  updatedAt: string;
}

export function getLocalUser(username: string): LocalUserRow | undefined {
  const stmt = db.prepare('SELECT username, passwordHash, displayName, createdAt, updatedAt FROM local_users WHERE username = ?');
  return stmt.get(username) as LocalUserRow | undefined;
}

export function hasAnyLocalUser(): boolean {
  const row = db.prepare('SELECT COUNT(*) as n FROM local_users').get() as { n: number };
  return row.n > 0;
}

/**
 * Make this the only local account, so an earlier break-glass password stops
 * working. `alongside` runs in the same transaction: if it throws, nothing changes.
 */
export function replaceLocalUsers(
  username: string,
  passwordHash: string,
  displayName: string | null,
  alongside: () => void,
): void {
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare('DELETE FROM local_users').run();
    db.prepare(`
      INSERT INTO local_users (username, passwordHash, displayName, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?)
    `).run(username, passwordHash, displayName, now, now);
    alongside();
  })();
}
