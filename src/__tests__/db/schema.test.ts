// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCHEMA_VERSION, migrate } from '@/lib/db/schema';

let dir: string;
let file: string;
const open = new Set<Database.Database>();
const connect = (target = file) => {
  const db = new Database(target);
  open.add(db);
  return db;
};
const versionOf = (db: Database.Database) => db.pragma('user_version', { simple: true });
const copies = () => fs.readdirSync(dir).filter((name) => name.includes('.before-schema-'));

/** The tables of release 2.0.0 that this version changes, with one row each. */
function writeOldDatabase() {
  const db = connect();
  db.exec(`
    CREATE TABLE passkeys (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL, webAuthnUserId TEXT NOT NULL, credentialPublicKey BLOB NOT NULL,
      counter INTEGER NOT NULL, transports TEXT, credentialDeviceType TEXT NOT NULL, credentialBackedUp INTEGER NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP, lastUsedAt DATETIME, aaguid TEXT, providerName TEXT
    );
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, action TEXT NOT NULL, objectType TEXT NOT NULL,
      objectDn TEXT, objectName TEXT NOT NULL, performedBy TEXT NOT NULL, performedByDn TEXT, details TEXT, ipAddress TEXT,
      userAgent TEXT, severity TEXT NOT NULL, success INTEGER NOT NULL, errorMessage TEXT, metadata TEXT
    );
    INSERT INTO passkeys (id, userId, webAuthnUserId, credentialPublicKey, counter, credentialDeviceType, credentialBackedUp)
      VALUES ('key', 'alice', 'handle', x'00', 3, 'singleDevice', 0);
  `);
  const add = db.prepare(`
    INSERT INTO audit_log (timestamp, action, objectType, objectName, performedBy, details, severity, success)
    VALUES ('2026-12-01T10:00:00.000Z', ?, 'user', 'Jane', 'Anna', ?, 'info', 1)
  `);
  add.run('group_member_added', 'Added user to group: CN=Sales (EU),OU=Groups,DC=example,DC=com (Reason: ticket 7)');
  add.run('group_member_removed', 'Failed: Removed Doe, Jane from group (CN=Doe\\, Jane,OU=Staff,DC=example,DC=com)');
  add.run('user_modified', 'Moved to group: something');
  db.close();
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(tmpdir(), 'adm-schema-'));
  file = path.join(dir, 'ad_manager.db');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  for (const db of open) db.close();
  open.clear();
  fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('migrate', () => {
  it.skipIf(process.platform === 'win32')('keeps the copy private from its first byte', () => {
    writeOldDatabase();
    // As if the process ended before the mode was set afterwards.
    vi.spyOn(fs, 'chmodSync').mockImplementation(() => {});
    migrate(connect(), file);
    expect(fs.statSync(path.join(dir, copies()[0])).mode & 0o777).toBe(0o600);
  });

  it('updates a 2.0.0 database, keeps its rows and leaves a copy of the old file', () => {
    writeOldDatabase();
    const db = connect();
    migrate(db, file);

    expect(versionOf(db)).toBe(SCHEMA_VERSION);
    expect(db.prepare('SELECT id, counter, accountSid FROM passkeys').all()).toEqual([{ id: 'key', counter: 3, accountSid: null }]);
    expect(db.prepare('SELECT relatedDn FROM audit_log ORDER BY id').pluck().all()).toEqual([
      'CN=Sales (EU),OU=Groups,DC=example,DC=com',
      'CN=Doe\\, Jane,OU=Staff,DC=example,DC=com',
      null,
    ]);

    expect(copies()).toHaveLength(1);
    const copy = connect(path.join(dir, copies()[0]));
    expect(versionOf(copy)).toBe(0);
    expect(copy.prepare('SELECT COUNT(*) FROM audit_log').pluck().get()).toBe(3);

    migrate(db, file);
    expect(copies()).toHaveLength(1);
  });

  it('creates a new database without a copy', () => {
    const db = connect();
    migrate(db, file);
    expect(versionOf(db)).toBe(SCHEMA_VERSION);
    expect(copies()).toEqual([]);
  });

  it('refuses a database from a newer version and does not touch it', () => {
    const db = connect();
    db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    expect(() => migrate(db, file)).toThrow(/written by a newer version of AD Manager/);
    expect(db.prepare('SELECT COUNT(*) FROM sqlite_master').pluck().get()).toBe(0);
  });

  it('changes nothing when the copy cannot be made', () => {
    writeOldDatabase();
    const db = connect();
    expect(() => migrate(db, path.join(dir, 'missing', 'ad_manager.db'))).toThrow(/could not be copied/);
    expect(versionOf(db)).toBe(0);
    expect(db.prepare("SELECT 1 FROM pragma_table_info('audit_log') WHERE name = 'relatedDn'").get()).toBeUndefined();
  });
});
