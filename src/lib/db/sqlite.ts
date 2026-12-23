import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { resolveDataDir } from '../utils/env-writer';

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

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS passkeys (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL, -- sAMAccountName
    webAuthnUserId TEXT NOT NULL, -- ID generated for WebAuthn
    credentialPublicKey BLOB NOT NULL,
    counter INTEGER NOT NULL,
    transports TEXT, -- JSON array of strings
    credentialDeviceType TEXT NOT NULL,
    credentialBackedUp INTEGER NOT NULL,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    lastUsedAt DATETIME
  );

  -- Persistent challenge store (survives HMR restarts unlike in-memory Map)
  CREATE TABLE IF NOT EXISTS webauthn_challenges (
    key TEXT PRIMARY KEY,
    challenge TEXT NOT NULL,
    userId TEXT,
    ipAddress TEXT,
    expires INTEGER NOT NULL
  );

  -- Revoked JWT ids, persisted so that logout and revocation survive restarts.
  -- A cleanup task prunes expired rows.
  CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti TEXT PRIMARY KEY,
    expiresAt INTEGER NOT NULL,
    revokedAt INTEGER NOT NULL
  );

  -- Persistent audit log. History survives restarts, and retention is enforced
  -- by pruning old rows.
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,        -- ISO8601 UTC
    action TEXT NOT NULL,
    objectType TEXT NOT NULL,
    objectDn TEXT,
    objectName TEXT NOT NULL,
    performedBy TEXT NOT NULL,
    performedByDn TEXT,
    details TEXT,
    ipAddress TEXT,
    userAgent TEXT,
    severity TEXT NOT NULL,
    success INTEGER NOT NULL,       -- 0 / 1
    errorMessage TEXT,
    metadata TEXT                   -- JSON-encoded blob
  );

  -- Progressive lockout records for the auth IP + account limiters. Persisted,
  -- so restarting the container does not lift a lockout.
  CREATE TABLE IF NOT EXISTS rate_limit_attempts (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    first_attempt_at INTEGER NOT NULL,
    last_attempt_at INTEGER NOT NULL,
    locked_until INTEGER,
    lockout_count INTEGER NOT NULL,
    daily_reset_at INTEGER NOT NULL
  );

  -- Sliding/fixed-window counters for the general, API, and WebAuthn rate
  -- limiters.
  CREATE TABLE IF NOT EXISTS rate_limit_windows (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    window_start INTEGER NOT NULL,
    window_ms INTEGER NOT NULL
  );

  -- Every LDAP call that was slow (>= LDAP_SLOW_MS), timed out
  -- (hit the total wall-clock deadline), or errored is recorded here, so
  -- intermittent gateway timeouts can be diagnosed across restarts,
  -- not just in whatever window of live logs the operator happens to be
  -- tailing. Written from src/lib/ldap/client.ts's withLdap() — the single
  -- choke point every service calls through. Only the operation SHAPE
  -- (duration, read-vs-write, outcome, error class) is stored, never a raw
  -- filter or DN — this table must never carry directory contents.
  CREATE TABLE IF NOT EXISTS ldap_slow_operations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,       -- ISO8601 UTC
    durationMs INTEGER NOT NULL,
    idempotent INTEGER NOT NULL,   -- 0/1 — read vs write operation
    outcome TEXT NOT NULL,         -- 'ok' (succeeded, just slow) | 'timeout' | 'error'
    errorName TEXT,
    requestId TEXT
  );

  -- Create indexes for faster lookups
  CREATE INDEX IF NOT EXISTS idx_passkeys_userid ON passkeys(userId);
  CREATE INDEX IF NOT EXISTS idx_passkeys_webauthnuserid ON passkeys(webAuthnUserId);
  CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires ON revoked_tokens(expiresAt);
  CREATE INDEX IF NOT EXISTS idx_audit_log_timestamp ON audit_log(timestamp DESC);
  CREATE INDEX IF NOT EXISTS idx_audit_log_performedBy ON audit_log(performedBy);
  CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);
  CREATE INDEX IF NOT EXISTS idx_audit_log_objectType ON audit_log(objectType);
  CREATE INDEX IF NOT EXISTS idx_audit_log_severity ON audit_log(severity);
  CREATE INDEX IF NOT EXISTS idx_rate_limit_attempts_locked_until ON rate_limit_attempts(locked_until);
  CREATE INDEX IF NOT EXISTS idx_rate_limit_attempts_daily_reset ON rate_limit_attempts(daily_reset_at);
  CREATE INDEX IF NOT EXISTS idx_rate_limit_windows_window_start ON rate_limit_windows(window_start);
  CREATE INDEX IF NOT EXISTS idx_ldap_slow_ops_timestamp ON ldap_slow_operations(timestamp DESC);

  -- Break-glass local administrator accounts created by the
  -- first-time setup wizard. Used when AD is unreachable or misconfigured.
  -- Passwords are stored as scrypt hashes only (see local-user.service.ts),
  -- never plaintext. Usernames are stored lowercased (see normaliseUsername).
  CREATE TABLE IF NOT EXISTS local_users (
    username TEXT PRIMARY KEY,
    passwordHash TEXT NOT NULL,
    displayName TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
`);

// --- Idempotent migrations (additive only, no drops or renames) ---
function hasColumn(table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some(r => r.name === column);
}

// Add a column if missing. The hasColumn check is not atomic across processes
// (e.g. `next build` collects page data with multiple workers that each open
// this DB), so two workers can both observe a missing column and race to add
// it — tolerate the resulting "duplicate column name" instead of crashing.
function addColumnIfMissing(table: string, column: string, type: string): void {
  if (hasColumn(table, column)) return;
  try {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  } catch (err) {
    if (!(err instanceof Error && /duplicate column name/i.test(err.message))) {
      throw err;
    }
  }
}

// Persist the expected userVerification level alongside the challenge
addColumnIfMissing('webauthn_challenges', 'userVerification', 'TEXT');

// Bind challenges to sessionToken and userAgent
addColumnIfMissing('webauthn_challenges', 'sessionToken', 'TEXT');
addColumnIfMissing('webauthn_challenges', 'userAgent', 'TEXT');

// Persist the AAGUID and resolved provider name captured at registration
addColumnIfMissing('passkeys', 'aaguid', 'TEXT');
addColumnIfMissing('passkeys', 'providerName', 'TEXT');

// objectSid of the owner: a sAMAccountName can be given to another person later
addColumnIfMissing('passkeys', 'accountSid', 'TEXT');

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
 * Validate that the challenge was created within the same session.
 * Returns true if sessionToken matches or if no sessionToken was stored.
 */
export function validateChallengeSession(key: string, sessionToken: string): boolean {
  const row = db.prepare(
    'SELECT sessionToken FROM webauthn_challenges WHERE key = ?'
  ).get(key) as { sessionToken: string | null } | undefined;

  if (!row) return false;
  if (!row.sessionToken) return true;
  return row.sessionToken === sessionToken;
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

// App Settings Table
db.exec(`
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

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

export function setAppSetting(key: string, value: string): void {
  const stmt = db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  stmt.run(key, value);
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
}

export function insertAuditLog(entry: AuditLogInsert): number {
  const stmt = db.prepare(`
    INSERT INTO audit_log (
      timestamp, action, objectType, objectDn, objectName,
      performedBy, performedByDn, details, ipAddress, userAgent,
      severity, success, errorMessage, metadata
    ) VALUES (
      @timestamp, @action, @objectType, @objectDn, @objectName,
      @performedBy, @performedByDn, @details, @ipAddress, @userAgent,
      @severity, @success, @errorMessage, @metadata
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
  });
  return Number(info.lastInsertRowid);
}

export interface AuditLogQuery {
  action?: string;
  objectType?: string;
  performedBy?: string;
  severity?: string;
  startDate?: string;
  endDate?: string;
  search?: string;       // matches objectName / performedBy / details
  successOnly?: boolean;
  failuresOnly?: boolean;
}

function buildAuditWhere(q: AuditLogQuery): { where: string; params: Record<string, unknown> } {
  const clauses: string[] = [];
  const params: Record<string, unknown> = {};
  if (q.action) { clauses.push('action = @action'); params.action = q.action; }
  if (q.objectType) { clauses.push('objectType = @objectType'); params.objectType = q.objectType; }
  if (q.performedBy) { clauses.push('performedBy = @performedBy'); params.performedBy = q.performedBy; }
  if (q.severity) { clauses.push('severity = @severity'); params.severity = q.severity; }
  if (q.startDate) { clauses.push('timestamp >= @startDate'); params.startDate = q.startDate; }
  if (q.endDate) { clauses.push('timestamp <= @endDate'); params.endDate = q.endDate; }
  if (q.successOnly) { clauses.push('success = 1'); }
  if (q.failuresOnly) { clauses.push('success = 0'); }
  if (q.search) {
    clauses.push('(objectName LIKE @search OR performedBy LIKE @search OR details LIKE @search)');
    params.search = `%${q.search}%`;
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export function queryAuditLogs(
  q: AuditLogQuery,
  page: number,
  pageSize: number,
): { items: AuditLogRow[]; total: number } {
  const { where, params } = buildAuditWhere(q);
  const offset = Math.max(0, (page - 1) * pageSize);
  const countStmt = db.prepare(`SELECT COUNT(*) as n FROM audit_log ${where}`);
  const total = (countStmt.get(params) as { n: number }).n;
  const itemsStmt = db.prepare(`
    SELECT * FROM audit_log ${where}
    ORDER BY timestamp DESC, id DESC
    LIMIT @limit OFFSET @offset
  `);
  const items = itemsStmt.all({ ...params, limit: pageSize, offset }) as AuditLogRow[];
  return { items, total };
}

export function getAuditLogRow(id: number): AuditLogRow | undefined {
  return db.prepare('SELECT * FROM audit_log WHERE id = ?').get(id) as AuditLogRow | undefined;
}

export function getAuditCount(): number {
  return (db.prepare('SELECT COUNT(*) as n FROM audit_log').get() as { n: number }).n;
}

/**
 * Retention enforcement. Deletes audit rows older than `daysToKeep`.
 * Returns the number of rows pruned. Caller should run this on a daily timer.
 */
export function pruneAuditLogs(daysToKeep: number): number {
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
