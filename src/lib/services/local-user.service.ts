/**
 * Local administrator accounts — break-glass access for when AD is
 * unreachable or misconfigured. The account is created by the first-time setup
 * wizard and verified on the login path when AD cannot be reached or does not
 * have the account.
 *
 * Passwords are hashed with scrypt (Node built-in crypto, no new dependency)
 * and stored in the `local_users` SQLite table; this module never sees
 * plaintext at rest. Hash format:
 * `scrypt$N$r$p$<salt-b64>$<key-b64>`.
 *
 * DB access goes through a dynamic `await import('../db/sqlite')` so this
 * module stays import-safe in Edge/test contexts that never touch the login
 * fallback (same lazy pattern auth.service uses for `../ldap`).
 */

import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto';

/**
 * Promise wrapper around callback scrypt with explicit options typing
 * (avoids the ambiguous promisify overloads in @types/node).
 */
function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  opts: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keylen, opts, (err, derived) => {
      if (err) reject(err);
      else resolve(derived as Buffer);
    });
  });
}

// Interactive-login grade scrypt cost (OWASP Password Storage guidance for
// the interactive-login band). Verification of one hash costs ~50-100ms —
// acceptable on the login path, prohibitive for offline guessing.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_LEN = 16;

// Upper bounds for parameters parsed back out of a stored hash. Stored hashes
// are written by us, but a tampered DB row must not turn verification into a
// CPU-DoS (scrypt with attacker-chosen N would block the event loop).
const MAX_N = 1 << 20;
const MAX_RP = 32;
const MAX_KEY_LEN = 128;

export interface VerifiedLocalUser {
  username: string;
  displayName: string | null;
}

/**
 * Normalise a local username for storage and lookup. Lowercased so
 * `Admin` and `admin` are the same account (matches AD's own
 * case-insensitivity for sAMAccountName).
 */
export function normaliseUsername(username: string): string {
  return username.trim().toLowerCase();
}

/**
 * Hash a password with a fresh random salt. Pure crypto — unit-tested
 * without a database.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = (await scryptAsync(password, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  })) as Buffer;
  return [
    'scrypt',
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString('base64'),
    key.toString('base64'),
  ].join('$');
}

/**
 * Verify a password against a stored hash. Returns false for malformed
 * hashes and uses timingSafeEqual so comparison time does not leak the
 * prefix length. Pure crypto — unit-tested without a database.
 */
export async function verifyPasswordHash(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (
    !Number.isInteger(n) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    n <= 1 ||
    r < 1 ||
    p < 1 ||
    n > MAX_N ||
    r > MAX_RP ||
    p > MAX_RP
  ) {
    return false;
  }
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4], 'base64');
    expected = Buffer.from(parts[5], 'base64');
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0 || expected.length > MAX_KEY_LEN) {
    return false;
  }
  let actual: Buffer;
  try {
    actual = (await scryptAsync(password, salt, expected.length, {
      N: n,
      r,
      p,
    })) as Buffer;
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

// Dummy hash used when no local account matches, so unknown-user and
// wrong-password attempts cost the same scrypt round (no user-enumeration
// via timing). Generated once per process; its value is irrelevant.
let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(randomBytes(16).toString('hex'));
  return dummyHashPromise;
}

/**
 * Create the local administrator account, replacing any earlier one.
 * `alongside` runs in the same database transaction, so either both take
 * effect or neither does.
 */
export async function createLocalAdmin(
  username: string,
  password: string,
  alongside: () => void,
): Promise<VerifiedLocalUser> {
  const normalised = normaliseUsername(username);
  if (!normalised) throw new Error('Local admin username is required');
  if (!password) throw new Error('Local admin password is required');
  const { replaceLocalUsers } = await import('../db/sqlite');
  const hash = await hashPassword(password);
  replaceLocalUsers(normalised, hash, 'Local Administrator', alongside);
  return { username: normalised, displayName: 'Local Administrator' };
}

/**
 * Verify local credentials. Returns the account on success, null otherwise —
 * including the unknown-user case (after a dummy scrypt round, see above).
 * Throws only on DB errors; callers fail closed.
 */
export async function verifyLocalUser(
  username: string,
  password: string,
): Promise<VerifiedLocalUser | null> {
  const { getLocalUser } = await import('../db/sqlite');
  const row = getLocalUser(normaliseUsername(username));
  if (!row) {
    await verifyPasswordHash(password, await dummyHash());
    return null;
  }
  const ok = await verifyPasswordHash(password, row.passwordHash);
  if (!ok) return null;
  return { username: row.username, displayName: row.displayName };
}
