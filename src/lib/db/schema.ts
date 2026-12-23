/**
 * The SQLite schema and its versions. `PRAGMA user_version` counts how many
 * entries of MIGRATIONS a file has. Add a change at the end of the list, and
 * never edit an entry that was released: files that have it do not run it again.
 */

import fs from 'fs';
import path from 'path';
import type { Database } from 'better-sqlite3';

/**
 * The tables of the first versioned schema. Files written by 2.0.x have version
 * 0 and some or all of these tables, so every statement also works on them.
 */
function baseline(db: Database): void {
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

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

  const addColumnIfMissing = (table: string, column: string, type: string) => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!columns.some(({ name }) => name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  };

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
}

/**
 * `relatedDn` is the second object of an audit event: the group or the member of
 * a membership change, the new DN after a move, the account that groups were
 * copied from. With it, the history of an object is one indexed search. Older
 * membership events have that DN only in their text.
 */
function auditRelatedDn(db: Database): void {
  db.exec(`
    ALTER TABLE audit_log ADD COLUMN relatedDn TEXT;
    CREATE INDEX IF NOT EXISTS idx_audit_log_objectDn ON audit_log(objectDn COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS idx_audit_log_relatedDn ON audit_log(relatedDn COLLATE NOCASE);
  `);
  const update = db.prepare('UPDATE audit_log SET relatedDn = ? WHERE id = ?');
  const rows = db
    .prepare("SELECT id, details FROM audit_log WHERE action IN ('group_member_added', 'group_member_removed') AND details IS NOT NULL")
    .all() as { id: number; details: string }[];
  for (const { id, details } of rows) {
    const text = details.replace(/ \(Reason: .*\)$/, '');
    const dn = /(?:to|from) group(?:: (.+)| \((.+)\))$/.exec(text);
    if (dn) update.run(dn[1] ?? dn[2], id);
  }
}

const MIGRATIONS = [baseline, auditRelatedDn];
export const SCHEMA_VERSION = MIGRATIONS.length;

const versionOf = (db: Database) => db.pragma('user_version', { simple: true }) as number;

/** A complete copy beside the file, for going back to the previous version of the app. */
function copyBefore(db: Database, file: string): void {
  const { dir, name, ext } = path.parse(file);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const target = path.join(/* turbopackIgnore: true */ dir, `${name}.before-schema-${SCHEMA_VERSION}.${stamp}-${process.pid}${ext}`);
  try {
    // The copy holds the audit log and a password hash, so it is private from its first byte.
    fs.closeSync(fs.openSync(target, 'wx', 0o600));
    db.prepare('VACUUM INTO ?').run(target);
  } catch (cause) {
    throw new Error(`The database must be changed for this version, but it could not be copied to ${target} first. Nothing was changed.`, { cause });
  }
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // The file system has no POSIX permissions; sqlite.ts warns about that for the database itself.
  }
  console.log(`[sqlite] copied the database to ${target} before changing its schema`);
}

/**
 * Bring a database to SCHEMA_VERSION, all or nothing. `file` is null for a
 * database in memory. Throws for a file that a newer version has written.
 */
export function migrate(db: Database, file: string | null): void {
  const found = versionOf(db);
  if (found > SCHEMA_VERSION) {
    throw new Error(
      `The database ${file} was written by a newer version of AD Manager (schema ${found}, this version knows ${SCHEMA_VERSION}). ` +
      'Start that version again, or restore the copy that it made before the update.'
    );
  }
  if (found === SCHEMA_VERSION) return;

  const hasTables = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table'").get() !== undefined;
  if (file && hasTables) copyBefore(db, file);
  db.transaction(() => {
    // Read again: another process may have finished the same change by now.
    for (let version = versionOf(db); version < SCHEMA_VERSION; version++) MIGRATIONS[version](db);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  }).immediate();
}
