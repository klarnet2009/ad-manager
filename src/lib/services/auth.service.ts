/**
 * Authentication Service
 */

import { SignJWT, jwtVerify, type JWTPayload } from 'jose';
import { createHash, randomUUID } from 'crypto';
import type { Client, Entry } from 'ldapts';
import { LoginRequest, LoginResponse, SessionUser, Role } from '../types';
import { SessionConfig } from '../config';
import { AuthError } from '../utils/auth-utils';
import { isSameDn, parseDn } from '../utils/dn-scope';
import {
  checkAccountRateLimit,
  recordFailedAccountAttempt,
  recordSuccessfulAccountLogin,
} from '../utils/rate-limiter';
import { requestContext } from '../utils/request-context';
import { logAuditEvent } from './audit.service';
import { escapeLDAPFilter, verifyCredentials, withLdap } from '../ldap';

/**
 * Secret key for JWT signing
 * Lazily resolved so the module can load in test/build contexts, but any
 * attempt to actually sign/verify a token will fail loudly unless a strong
 * secret is configured.
 */
let _jwtSecret: Uint8Array | null = null;
function getJwtSecret(): Uint8Array {
  if (_jwtSecret) return _jwtSecret;
  const s = process.env.NEXTAUTH_SECRET;
  if (
    !s ||
    s.length < 32 ||
    s === 'dev-secret-key-do-not-use-in-production' ||
    s === 'change-me-in-production'
  ) {
    throw new Error(
      'NEXTAUTH_SECRET is missing, too short (<32), or set to a known insecure default. Set a strong secret.'
    );
  }
  _jwtSecret = new TextEncoder().encode(s);
  return _jwtSecret;
}

const ALG = 'HS256';

// Defense-in-depth: env-validator already blocks demo mode in production,
// but refuse here too so a misconfigured prod build cannot accidentally
// enable demo auth.
if (
  process.env.NODE_ENV === 'production' &&
  process.env.ENABLE_DEMO_MODE === 'true'
) {
  throw new Error(
    'ENABLE_DEMO_MODE=true is not allowed when NODE_ENV=production.'
  );
}

const KNOWN_INSECURE_DEMO_USERNAMES = ['demo', ''];
const KNOWN_INSECURE_DEMO_PASSWORDS = ['demo123', 'demo', 'password', ''];

/**
 * Demo account credentials.
 *
 * When demo mode is enabled, both DEMO_USERNAME and DEMO_PASSWORD must be
 * explicitly set in the environment to non-default values; otherwise the
 * module throws so the app refuses to start with a built-in demo/demo123
 * default. When demo mode is disabled, returns a sentinel so the existing
 * isDemoAccount() gate continues to short-circuit cleanly.
 */
const DEMO_ACCOUNT: { username: string; password: string } = (() => {
  if (process.env.ENABLE_DEMO_MODE !== 'true') {
    // Sentinel value — isDemoAccount() never reaches a real comparison
    // when demo mode is disabled.
    return { username: '', password: '' };
  }
  const username = process.env.DEMO_USERNAME;
  const password = process.env.DEMO_PASSWORD;
  if (
    !username ||
    !password ||
    KNOWN_INSECURE_DEMO_USERNAMES.includes(username) ||
    KNOWN_INSECURE_DEMO_PASSWORDS.includes(password)
  ) {
    throw new Error(
      'ENABLE_DEMO_MODE=true requires DEMO_USERNAME and DEMO_PASSWORD to be set to non-default values.'
    );
  }
  return { username, password };
})();

/**
 * Check if LDAP is configured
 */
function isLDAPConfigured(): boolean {
  return !!(
    process.env.LDAP_URL &&
    process.env.LDAP_BASE_DN &&
    process.env.LDAP_BIND_DN &&
    process.env.LDAP_BIND_PASSWORD &&
    process.env.LDAP_SEARCH_BASE
  );
}

/**
 * Check if demo mode is explicitly enabled
 */
function isDemoModeEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }
  return process.env.ENABLE_DEMO_MODE === 'true';
}

/**
 * Check if credentials match demo account (only when demo mode is enabled)
 */
function isDemoAccount(username: string, password: string): boolean {
  if (process.env.NODE_ENV === 'production') {
    return false;
  }
  if (!isDemoModeEnabled()) {
    return false;
  }
  return username === DEMO_ACCOUNT.username && password === DEMO_ACCOUNT.password;
}

/**
 * Create demo session user
 */
function createDemoSessionUser(): SessionUser {
  return {
    dn: 'CN=Demo User,CN=Users,DC=demo,DC=local',
    samAccountName: DEMO_ACCOUNT.username,
    displayName: 'Demo Administrator',
    email: 'demo@example.com',
    role: Role.ADMIN,
    permissions: [],
  };
}

// Built-in groups are matched by RID, so a renamed or localized one still works
// and another group with the same name does not count.
const WELL_KNOWN_GROUP_RIDS: Record<string, number> = {
  'domain admins': 512,
  'enterprise admins': 519,
};

/**
 * Parse a group setting. Entries are names, SIDs or full DNs, separated by
 * `;` or by `,`. tier0.service reads ADMIN_GROUPS with the same rule.
 */
function parseGroupSetting(value: string | undefined, fallback: string): string[] {
  const setting = value?.trim() || fallback;
  return setting
    .split(setting.includes(';') ? ';' : /,(?!\s*(?:CN|OU|DC)=)/i)
    .map((group) => group.trim())
    .filter(Boolean);
}

const DEFAULT_ADMIN_GROUPS = 'Domain Admins,Enterprise Admins';

/** The configured groups whose direct members may sign in. */
export function signInGroups(): string[] {
  return parseGroupSetting(process.env.ALLOWED_LOGIN_GROUPS, DEFAULT_ADMIN_GROUPS);
}

/** The DN of a configured group, or null when it does not name exactly one group. */
async function resolveGroupDn(client: Client, group: string, domainSid: string): Promise<string | null> {
  if (parseDn(group)) return group;

  const rid = WELL_KNOWN_GROUP_RIDS[group.toLowerCase()];
  const sid = rid ? `${domainSid}-${rid}` : /^S-1-[\d-]+$/i.test(group) ? group : null;
  // Built-in groups live outside a narrowed search base, so search the whole domain.
  const domainRoot = (parseDn(process.env.LDAP_BASE_DN ?? '') ?? [])
    .filter((rdn) => rdn.type === 'dc')
    .map((rdn) => `DC=${rdn.value}`)
    .join(',');
  const { searchEntries } = await client.search(domainRoot, {
    scope: 'sub',
    filter: sid ? `(objectSid=${sid})` : `(&(objectClass=group)(cn=${escapeLDAPFilter(group)}))`,
    attributes: ['cn'],
  });
  if (searchEntries.length === 1) return searchEntries[0].dn;
  console.warn(
    `[AUTH] Configured group "${group}" matches ${searchEntries.length} groups, so it is ignored. Use its full DN or SID.`
  );
  return null;
}

/** ldapts returns an empty array for a requested attribute that is absent. */
function attributeValues(entry: Entry, name: string): string[] {
  const value = entry[name];
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).map(String);
}

function parseSid(entry: Entry): string | null {
  const value = entry.objectSid;
  const sid = Array.isArray(value) ? value[0] : value;
  if (!Buffer.isBuffer(sid) || sid.length < 8 || sid.length !== 8 + sid[1] * 4) return null;
  const parts = [sid[0], sid.readUIntBE(2, 6)];
  for (let i = 0; i < sid[1]; i++) parts.push(sid.readUInt32LE(8 + i * 4));
  return `S-${parts.join('-')}`;
}

const ACCOUNT_DISABLED = 0x2;
const ACCOUNT_LOCKED = 0x10;

/** Why the account may not sign in, or null when it may. */
function accountBlock(entry: Entry): string | null {
  const [uac] = attributeValues(entry, 'userAccountControl');
  if (uac === undefined) return 'Account state could not be read';
  if (Number(uac) & ACCOUNT_DISABLED) return 'Account is disabled';

  // 100 ns intervals since 1601; 0 and the maximum value mean "never".
  const expires = Number(attributeValues(entry, 'accountExpires')[0] ?? 0);
  if (expires > 0 && expires / 1e4 - 11_644_473_600_000 <= Date.now()) return 'Account has expired';

  // lockoutTime stays set after the lockout has ended; this computed flag does not.
  const computed = Number(attributeValues(entry, 'msDS-User-Account-Control-Computed')[0] ?? 0);
  if (computed & ACCOUNT_LOCKED) return 'Account is locked in Active Directory';
  return null;
}

interface DirectoryAccount {
  user: SessionUser;
  objectSid: string;
  /** Why this account may not use the app, or null when it may. */
  denied: string | null;
}

/**
 * Read an account with its current state, groups and role. Null means that AD
 * answered and has no such account; any failure to ask AD throws.
 */
async function findDirectoryAccount(by: { username: string } | { objectSid: string }): Promise<DirectoryAccount | null> {
  const match = 'username' in by
    ? `(sAMAccountName=${escapeLDAPFilter(by.username)})`
    : `(objectSid=${escapeLDAPFilter(by.objectSid)})`;

  return withLdap(async (client) => {
    const { searchEntries } = await client.search(process.env.LDAP_SEARCH_BASE || '', {
      filter: `(&(objectClass=user)(!(objectClass=computer))${match})`,
      scope: 'sub',
      attributes: [
        'cn', 'sAMAccountName', 'displayName', 'mail', 'memberOf', 'objectSid',
        'userAccountControl', 'accountExpires', 'msDS-User-Account-Control-Computed',
      ],
      explicitBufferAttributes: ['objectSid'],
    });
    if (searchEntries.length !== 1) return null;
    const entry = searchEntries[0];
    const objectSid = parseSid(entry);
    if (!objectSid) throw new Error('The account has no readable objectSid');

    const memberOf = attributeValues(entry, 'memberOf');
    const domainSid = objectSid.slice(0, objectSid.lastIndexOf('-'));
    const resolved = new Map<string, string | null>();
    const isMember = async (groups: string[]): Promise<boolean> => {
      for (const group of groups) {
        if (!resolved.has(group)) resolved.set(group, await resolveGroupDn(client, group, domainSid));
        const groupDn = resolved.get(group);
        if (groupDn && memberOf.some((dn) => isSameDn(dn, groupDn))) return true;
      }
      return false;
    };

    let denied = accountBlock(entry);
    if (!denied && !(await isMember(signInGroups()))) {
      denied = 'User is not a member of allowed login groups';
    }
    let role = Role.READ_ONLY;
    if (!denied) {
      if (await isMember(parseGroupSetting(process.env.ADMIN_GROUPS, DEFAULT_ADMIN_GROUPS))) role = Role.ADMIN;
      else if (await isMember(parseGroupSetting(process.env.OPERATOR_GROUPS, 'Help Desk,Support Staff'))) role = Role.OPERATOR;
    }

    const samAccountName = attributeValues(entry, 'sAMAccountName')[0];
    if (!samAccountName) throw new Error('The account has no readable sAMAccountName');
    return {
      user: {
        dn: entry.dn,
        samAccountName,
        displayName: attributeValues(entry, 'displayName')[0] || attributeValues(entry, 'cn')[0] || samAccountName,
        email: attributeValues(entry, 'mail')[0] || '',
        role,
        permissions: [],
      },
      objectSid,
      denied,
    };
  }, { idempotent: true });
}

/**
 * Short stable fingerprint of the submitted username for log lines. People
 * sometimes type their password into the username field, so the raw value is
 * never logged on failed sign-ins. The fingerprint is deterministic per
 * username, so brute-force detection still works; the 12-hex prefix gives
 * ~48 bits, enough to correlate log lines.
 */
function fingerprintUsername(username: string): string {
  if (!username) return '<empty>';
  return createHash('sha256').update(username.trim().toLowerCase()).digest('hex').slice(0, 12);
}

/** A session can be extended until this long after the sign-in. */
const MAX_SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;

interface SessionOrigin {
  isDemo?: boolean;
  isLocal?: boolean;
  /** Identifies the AD account; a sAMAccountName can be given to someone else. */
  objectSid?: string;
  /** Time of the sign-in in seconds; kept when the session is extended. */
  authTime?: number;
}

/**
 * Issue a session. `isDemo` marks the token so the
 * verify path can distinguish a real session whose `sub` happens to equal
 * `DEMO_USERNAME` from an actual demo session.
 */
async function createSession(user: SessionUser, origin: SessionOrigin): Promise<LoginResponse> {
  const authTime = origin.authTime ?? Math.floor(Date.now() / 1000);
  const expiresAt = new Date(Math.min(Date.now() + SessionConfig.maxAge, authTime * 1000 + MAX_SESSION_LIFETIME_MS));
  // The issuer is set via setIssuer() (not as a raw claim) so it
  // pairs cleanly with `issuer: 'ad-manager'` on verify. setSubject() pins
  // `sub` to the samAccountName so jose can do its own subject checks if we
  // ever add them. jti remains a per-token UUID for revocation tracking.
  // `demo: true` is set ONLY on tokens minted by the demo path so a real AD
  // user whose samAccountName collides with DEMO_USERNAME cannot be promoted
  // to ADMIN via the demo branch in validateSession.
  const token = await new SignJWT({
    role: user.role,
    dn: user.dn,
    displayName: user.displayName,
    email: user.email,
    jti: randomUUID(), // Unique token ID for blacklist tracking
    auth_time: authTime,
    ...(origin.isDemo ? { demo: true as const } : {}),
    ...(origin.isLocal ? { local: true as const } : {}),
    ...(origin.objectSid ? { objectSid: origin.objectSid } : {}),
  })
    .setProtectedHeader({ alg: ALG })
    .setIssuer('ad-manager')
    .setSubject(user.samAccountName)
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(getJwtSecret());
  return { user, token, expiresAt };
}

/**
 * Attempt a break-glass login against the local administrator account
 * created by the first-time setup wizard. Returns a session on success,
 * null otherwise. Never throws for bad credentials — callers keep their
 * canonical "invalid credentials" message so the existence of a local
 * account is not observable. DB errors fail closed to null.
 */
async function tryLocalLogin(username: string, password: string): Promise<LoginResponse | null> {
  const { verifyLocalUser } = await import('./local-user.service');
  let record;
  try {
    record = await verifyLocalUser(username, password);
  } catch (err) {
    console.error('[AUTH] Local user verification failed:', err instanceof Error ? err.message : err);
    return null;
  }
  if (!record) return null;
  const sessionUser: SessionUser = {
    dn: `local:${record.username}`,
    samAccountName: record.username,
    displayName: record.displayName || record.username,
    email: '',
    role: Role.ADMIN,
    permissions: [],
  };
  const session = await createSession(sessionUser, { isLocal: true });
  await logAuditEvent('login', 'system', sessionUser.displayName, sessionUser.displayName, {
    objectDn: sessionUser.dn,
    details: 'Local administrator login (break-glass)',
    severity: 'info',
  }).catch(err => console.error('[AUTH] Failed to write audit log:', err));
  return session;
}

/** Record a refused sign-in. The detailed reason stays in the server log and the audit log. */
async function auditLoginFailure(account: string, reason: string, objectDn?: string): Promise<void> {
  console.warn(`[AUTH] Login failed for ${account}: ${reason}`);
  await logAuditEvent('login_failed', 'system', account, 'Unknown', {
    objectDn,
    details: reason,
    severity: 'warning',
    success: false,
  }).catch(err => console.error('[AUTH] Failed to write audit log:', err));
}

/**
 * Count an attempt before the password is checked, so that parallel requests
 * cannot share one. Returns whether a failure now means a new lockout.
 */
function consumeAccountAttempt(bucket: string): boolean {
  const limit = checkAccountRateLimit(bucket);
  if (!limit.allowed) throw new AuthError('locked', { retryAfterSeconds: limit.retryAfterSeconds });
  return recordFailedAccountAttempt(bucket);
}

/**
 * Authenticate user with LDAP, demo account, or local break-glass account.
 * Throws an AuthError when the sign-in is refused.
 */
export async function authenticate(credentials: LoginRequest): Promise<LoginResponse> {
  const { username, password } = credentials;

  if (!username || !password) {
    throw new Error('Username and password are required');
  }

  // Check for demo account first
  if (isDemoAccount(username, password)) {
    const sessionUser = createDemoSessionUser();
    // Mark the JWT as a demo session so validateSession
    // can refuse to short-circuit on a real AD account whose
    // samAccountName collides with DEMO_USERNAME.
    const session = await createSession(sessionUser, { isDemo: true });

    await logAuditEvent('login', 'system', sessionUser.displayName, sessionUser.displayName, {
      objectDn: sessionUser.dn,
      details: 'Demo mode login',
      severity: 'info',
    }).catch(err => console.error('[AUTH] Failed to write audit log:', err));

    return session;
  }

  let account: DirectoryAccount | null = null;
  let directoryDown = false;
  if (isLDAPConfigured()) {
    try {
      account = await findDirectoryAccount({ username });
    } catch (err) {
      directoryDown = true;
      console.error('[AUTH] Directory lookup failed:', err instanceof Error ? err.message : err);
    }
  }

  if (account) {
    const { user, objectSid, denied } = account;
    const locksAccount = consumeAccountAttempt(user.samAccountName);
    let passwordValid: boolean | null = null;
    try {
      // A transient connection, not the service account's one
      passwordValid = await verifyCredentials(user.dn, password);
    } catch (err) {
      console.error('[AUTH] Directory failed during the password check:', err instanceof Error ? err.message : err);
    }

    if (passwordValid === null) {
      directoryDown = true;
    } else {
      if (!passwordValid || denied) {
        await auditLoginFailure(user.samAccountName, passwordValid ? denied! : 'Invalid credentials provided', user.dn);
        throw new AuthError('invalid', { lockedAccount: locksAccount ? user.samAccountName : undefined });
      }
      recordSuccessfulAccountLogin(user.samAccountName);
      const session = await createSession(user, { objectSid });
      await logAuditEvent('login', 'system', user.displayName, user.displayName, {
        objectDn: user.dn,
        details: 'User authenticated successfully via password',
        severity: 'info',
      }).catch(err => console.error('[AUTH] Failed to write audit log:', err));
      return session;
    }
  }

  // The local account works only when AD cannot answer or does not have the
  // name. Its own bucket keeps an AD user of the same name from locking it.
  const bucket = `local:${username.trim().toLowerCase()}`;
  const locksAccount = consumeAccountAttempt(bucket);
  const local = await tryLocalLogin(username, password);
  if (local) {
    recordSuccessfulAccountLogin(bucket);
    return local;
  }
  // A password typed into the name field must not reach the logs.
  const label = `account outside AD (fp ${fingerprintUsername(username)})`;
  await auditLoginFailure(label, directoryDown ? 'Directory unavailable and no matching local account' : 'Account not found');
  throw new AuthError(directoryDown ? 'unavailable' : 'invalid', { lockedAccount: locksAccount ? label : undefined });
}

/**
 * Sign in an AD account without a password, after its passkey was verified.
 * AD never sees this sign-in, so the account state is checked here.
 */
export async function authenticateWithoutPassword(objectSid: string): Promise<LoginResponse> {
  let account: DirectoryAccount | null;
  try {
    account = await findDirectoryAccount({ objectSid });
  } catch (err) {
    console.error('[AUTH/WEBAUTHN] Directory lookup failed:', err instanceof Error ? err.message : err);
    throw new AuthError('unavailable');
  }

  if (!account || account.denied) {
    await auditLoginFailure(
      account?.user.samAccountName ?? `SID ${objectSid}`,
      `Passkey sign-in refused: ${account?.denied ?? 'Account not found'}`,
      account?.user.dn,
    );
    throw new AuthError('invalid');
  }

  const { user } = account;
  const session = await createSession(user, { objectSid });
  await logAuditEvent('login', 'system', user.displayName, user.displayName, {
    objectDn: user.dn,
    details: 'User authenticated successfully via WebAuthn/Passkey',
    severity: 'info',
  }).catch(err => console.error('[AUTH] Failed to write audit log:', err));
  return session;
}

/**
 * Validate session token
 */
export async function validateSession(token: string): Promise<SessionUser | null> {
  return (await readSession(token))?.user ?? null;
}

/**
 * Validate a session token and return its claims with the user.
 */
export async function readSession(token: string): Promise<{ user: SessionUser; claims: JWTPayload } | null> {
  // Revocation is by JTI and SQLite-backed; it is checked after the JWT
  // signature.
  const { isJtiBlacklisted } = await import('../utils/token-blacklist');

  try {
    // Pin algorithm + issuer on every verify so a token with another header
    // (alg:'none', alg:'RS256') is not accepted. The 5s clock tolerance
    // absorbs small clock differences.
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      issuer: 'ad-manager',
      clockTolerance: '5s',
    });

    // Check if the unique token ID is blacklisted
    const jti = payload.jti as string;
    if (jti && isJtiBlacklisted(jti)) {
      console.log('[AUTH] Token JTI is blacklisted');
      await logAuditEvent('session_invalid', 'system', (payload.displayName as string) || (payload.sub as string) || 'Unknown', 'System', {
        details: `Session validation rejected: blacklisted token jti=${jti}`,
        severity: 'warning',
        success: false,
      }).catch(err => console.error('[AUTH] Failed to write audit log:', err));
      return null;
    }

    // Only the claim set at issue marks a demo session, never the user name: a real
    // AD user may have the same name. A demo token is worthless once demo mode is off.
    if (payload.demo === true) {
      if (!isDemoModeEnabled()) return null;
      return { user: createDemoSessionUser(), claims: payload };
    }

    const user: SessionUser = {
      samAccountName: payload.sub as string,
      displayName: payload.displayName as string,
      dn: payload.dn as string,
      email: payload.email as string,
      role: payload.role as Role,
      permissions: []
    };
    // Only a verified session may name the user in the audit log.
    const context = requestContext.getStore();
    if (context) {
      context.performedBy = user.displayName;
      context.performedByDn = user.dn;
      context.role = user.role;
    }
    return { user, claims: payload };
  } catch (error) {
    console.error('Session validation error:', error instanceof Error ? error.name : 'Invalid session');
    return null;
  }
}

export { hasPermission } from '../utils/auth-utils';

/**
 * Logout user by invalidating the token's JTI
 */
export async function logout(token: string): Promise<void> {
  try {
    // Pin algorithm + issuer here too: only a genuine token may add its JTI to
    // the revocation list.
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      issuer: 'ad-manager',
      clockTolerance: '5s',
    });
    const jti = payload.jti as string;
    const exp = payload.exp ? new Date(payload.exp * 1000) : undefined;
    if (jti) {
      const { blacklistTokenByJti } = await import('../utils/token-blacklist');
      blacklistTokenByJti(jti, exp);
      console.log(`[AUTH] User session jti ${jti} invalidated`);
    } else {
      // Every token issued by `createSession` carries a jti, so only a token
      // from elsewhere gets here. It cannot be revoked; log it.
      console.warn('[AUTH] Logout token has no jti — cannot revoke; relying on JWT expiry');
    }

    await logAuditEvent('logout', 'system', (payload.displayName as string) || (payload.sub as string) || 'Unknown', (payload.displayName as string) || (payload.sub as string) || 'Unknown', {
      objectDn: payload.dn as string | undefined,
      details: `User logged out (jti=${jti || 'none'})`,
      severity: 'info',
    }).catch(err => console.error('[AUTH] Failed to write audit log:', err));
  } catch (error) {
    console.error('[AUTH] Failed to extract JTI on logout:', error);
  }
}

/**
 * Extend a session. The account state and role are read again, so a disabled
 * account or a removed group ends the session here. Null means the session is
 * over; an AuthError 'unavailable' means that AD could not be asked.
 */
export async function refreshSession(token: string): Promise<LoginResponse | null> {
  const session = await readSession(token);
  if (!session) return null;
  const { claims } = session;
  let { user } = session;

  const authTime = Number(claims.auth_time ?? claims.iat);
  // Negated, so that a missing time also ends the session.
  if (!(Date.now() < authTime * 1000 + MAX_SESSION_LIFETIME_MS)) return null;

  const origin: SessionOrigin = { authTime };
  if (claims.demo === true) {
    if (!isDemoModeEnabled()) return null;
    origin.isDemo = true;
  } else if (claims.local === true) {
    const { getLocalUser } = await import('../db/sqlite');
    const record = getLocalUser(user.samAccountName);
    // A password set after this sign-in ends the session too.
    if (!record || Date.parse(record.updatedAt) > (authTime + 1) * 1000) return null;
    origin.isLocal = true;
  } else {
    if (typeof claims.objectSid !== 'string') return null;
    let account: DirectoryAccount | null;
    try {
      account = await findDirectoryAccount({ objectSid: claims.objectSid });
    } catch (err) {
      console.error('[AUTH] Directory lookup failed during session refresh:', err instanceof Error ? err.message : err);
      throw new AuthError('unavailable');
    }
    if (!account || account.denied) {
      console.warn(`[AUTH] Session refresh refused for ${user.samAccountName}: ${account?.denied ?? 'Account not found'}`);
      return null;
    }
    user = account.user;
    origin.objectSid = account.objectSid;
  }

  const refreshed = await createSession(user, origin);
  const { blacklistTokenByJti } = await import('../utils/token-blacklist');
  blacklistTokenByJti(claims.jti as string, claims.exp ? new Date(claims.exp * 1000) : undefined);
  return refreshed;
}

/**
 * Get current user from request cookies
 * Returns the username or 'System' if no session found
 */
export async function getCurrentUserFromRequest(request: { cookies: { get: (name: string) => { value: string } | undefined } }): Promise<string> {
  try {
    const sessionCookie = request.cookies.get(SessionConfig.cookieName);
    if (!sessionCookie) {
      return 'System';
    }

    // The cookie value is a raw JWT string. The JSON form `{token,user}` is
    // accepted too.
    const token = extractTokenFromCookieValue(sessionCookie.value);
    const user = await validateSession(token);

    if (!user) {
      return 'System';
    }

    return user.displayName || user.samAccountName;
  } catch {
    return 'System';
  }
}

/**
 * Decode the session-cookie value into a JWT string.
 *
 * The cookie stores the raw JWT. A value of the form
 * `JSON.stringify({ token, user, expiresAt })` is accepted too, and the token
 * is taken from it.
 */
export function extractTokenFromCookieValue(value: string): string {
  if (!value) return '';
  // A JWT has exactly two dots and no leading `{` — cheap reject of JSON.
  if (value[0] !== '{') return value;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string') {
      return parsed.token;
    }
  } catch {
    // Not JSON — fall through and treat raw value as the token.
  }
  return value;
}
