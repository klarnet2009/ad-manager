/**
 * Authentication Service
 */

import { SignJWT, type JWTPayload } from 'jose';
import { createHash, randomUUID } from 'crypto';
import type { Client, Entry } from 'ldapts';
import { LoginRequest, LoginResponse, SessionUser, Role } from '../types';
import { SessionConfig } from '../config';
import { AuthError } from '../utils/auth-utils';
import { dnsDomainFromBaseDn } from '../utils/dn-helpers';
import { isSameDn, parseDn } from '../utils/dn-scope';
import { WELL_KNOWN_GROUP_RIDS, isSid } from '../utils/group-setting';
import { roleGroups } from '../utils/role-groups';
import {
  MAX_ATTEMPTS,
  checkAccountRateLimit,
  recordFailedAccountAttempt,
  recordSuccessfulAccountLogin,
} from '../utils/rate-limiter';
import { requestContext } from '../utils/request-context';
import { getJwtSecret, verifySessionToken } from '../utils/session-token';
import { auditActor, logAuditEvent } from './audit.service';
import { escapeLDAPFilter, verifyCredentials, withLdap } from '../ldap';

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

/** The configured groups whose direct members may sign in. */
export function signInGroups(): string[] {
  return roleGroups().signIn;
}

/** The DN of a configured group, or null when it does not name exactly one group. */
async function resolveGroupDn(client: Client, group: string, domainSid: string): Promise<string | null> {
  if (parseDn(group)) return group;

  const rid = WELL_KNOWN_GROUP_RIDS[group.toLowerCase()];
  const sid = rid ? `${domainSid}-${rid}` : isSid(group) ? group : null;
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
const DONT_EXPIRE_PASSWORD = 0x10000;
const PASSWORD_EXPIRED = 0x800000;

/** Active Directory counts 100 ns intervals since 1601. */
const fileTimeToMs = (value: number): number => value / 1e4 - 11_644_473_600_000;

/** Why the account may not sign in, or null when it may. */
function accountBlock(entry: Entry): string | null {
  const [uac] = attributeValues(entry, 'userAccountControl');
  if (uac === undefined) return 'Account state could not be read';
  if (Number(uac) & ACCOUNT_DISABLED) return 'Account is disabled';

  // 0 and the maximum value mean "never".
  const expires = Number(attributeValues(entry, 'accountExpires')[0] ?? 0);
  if (expires > 0 && fileTimeToMs(expires) <= Date.now()) return 'Account has expired';

  // lockoutTime stays set after the lockout has ended; this computed flag does not.
  const computed = Number(attributeValues(entry, 'msDS-User-Account-Control-Computed')[0] ?? 0);
  if (computed & ACCOUNT_LOCKED) return 'Account is locked in Active Directory';
  return null;
}

/**
 * Why AD refuses a sign-in with the right password too, or null when nothing of
 * that kind is known. AD answers "invalid credentials" in all these cases, so the
 * audit log gets the reason from here.
 */
function knownRefusal(entry: Entry): string | null {
  const [uac] = attributeValues(entry, 'userAccountControl');
  if (uac === undefined) return null;
  const block = accountBlock(entry);
  if (block) return block;
  const mustChange = attributeValues(entry, 'pwdLastSet')[0] === '0' && !(Number(uac) & DONT_EXPIRE_PASSWORD);
  if (mustChange) return 'The password must be changed at the next logon';
  const computed = Number(attributeValues(entry, 'msDS-User-Account-Control-Computed')[0] ?? 0);
  return computed & PASSWORD_EXPIRED ? 'The password has expired' : null;
}

/** What AD adds to a refusal when the password was right: time, workstation, password expired, disabled, account expired, must change. */
const PASSWORD_WAS_RIGHT = ['530', '531', '532', '533', '701', '773'];
const PASSWORD_WAS_WRONG = '52e';

/**
 * Why AD refused a password, for the audit log only. `dataCode` is what AD adds
 * to the refusal; other servers send none, and 775 (locked) comes for any password.
 */
function refusalReason(refusal: string | null, dataCode: string | undefined): string {
  if (dataCode && PASSWORD_WAS_RIGHT.includes(dataCode)) {
    return `Sign-in refused: ${refusal ?? 'Active Directory does not allow it now'} (the password was correct)`;
  }
  if (!refusal) return 'Invalid credentials provided';
  return `Sign-in refused: ${refusal}${dataCode === PASSWORD_WAS_WRONG ? ', and the password was wrong' : ' (the password was not confirmed)'}`;
}

interface DirectoryAccount {
  user: SessionUser;
  objectSid: string;
  /** Why this account may not use the app, or null when it may. */
  denied: string | null;
  /** Why AD does not accept even the right password, for the audit log only. */
  refusal: string | null;
  /** When the password was set (ms). Infinity when it must be changed or the time is not known. */
  passwordSetAt: number;
  /** AD does not tell when the password was set, and does not ask for a new one. */
  passwordAgeUnknown: boolean;
}

/**
 * The account that a person means with what Windows also accepts: `name`,
 * `DOMAIN\name` or `name@domain`. This app knows one domain, so the part before
 * a backslash is not checked: the password must match an account of this domain
 * in any case.
 */
function signInNameFilter(input: string): string {
  const name = input.trim().replace(/^[^\\]*\\/, '') || input;
  const logonName = `(sAMAccountName=${escapeLDAPFilter(name)})`;
  const at = name.lastIndexOf('@');
  if (at < 0) return logonName;
  const isOwnDomain = name.slice(at + 1).toLowerCase() === dnsDomainFromBaseDn(process.env.LDAP_BASE_DN ?? '')?.toLowerCase();
  return `(|${logonName}(userPrincipalName=${escapeLDAPFilter(name)})${isOwnDomain ? `(sAMAccountName=${escapeLDAPFilter(name.slice(0, at))})` : ''})`;
}

/**
 * Limit for the account check before a changing request. The request itself then
 * asks AD again, and both together must stay below the timeout of a reverse proxy.
 */
const ACCOUNT_CHECK_DEADLINE_MS = 5_000;

/**
 * Read an account with its current state, groups and role. Null means that AD
 * answered and has no such account; any failure to ask AD throws.
 */
async function findDirectoryAccount(
  by: { username: string } | { objectSid: string },
  totalDeadlineMs?: number,
): Promise<DirectoryAccount | null> {
  const match = 'username' in by ? signInNameFilter(by.username) : `(objectSid=${escapeLDAPFilter(by.objectSid)})`;

  return withLdap(async (client) => {
    const { searchEntries } = await client.search(process.env.LDAP_SEARCH_BASE || '', {
      filter: `(&(objectClass=user)(!(objectClass=computer))${match})`,
      scope: 'sub',
      attributes: [
        'cn', 'sAMAccountName', 'userPrincipalName', 'displayName', 'mail', 'memberOf', 'objectSid',
        'userAccountControl', 'accountExpires', 'msDS-User-Account-Control-Computed', 'pwdLastSet',
      ],
      explicitBufferAttributes: ['objectSid'],
    });
    // name@domain can be the user principal name of one account and the logon name of
    // another. Like AD, prefer the account that has it as its principal name.
    const named = 'username' in by && searchEntries.length > 1
      ? searchEntries.filter((entry) => attributeValues(entry, 'userPrincipalName')[0]?.toLowerCase() === by.username.trim().toLowerCase())
      : searchEntries;
    if (named.length !== 1) return null;
    const entry = named[0];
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
      if (await isMember(roleGroups().admin)) role = Role.ADMIN;
      else if (await isMember(roleGroups().operator)) role = Role.OPERATOR;
    }

    const samAccountName = attributeValues(entry, 'sAMAccountName')[0];
    if (!samAccountName) throw new Error('The account has no readable sAMAccountName');
    // NaN when the service account may not read the attribute.
    const pwdLastSet = Number(attributeValues(entry, 'pwdLastSet')[0]);
    const neverExpires = (Number(attributeValues(entry, 'userAccountControl')[0]) & DONT_EXPIRE_PASSWORD) !== 0;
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
      refusal: knownRefusal(entry),
      passwordSetAt: pwdLastSet > 0 ? fileTimeToMs(pwdLastSet) : Infinity,
      // 0 means "must be changed", which AD ignores for a password that never expires.
      passwordAgeUnknown: Number.isNaN(pwdLastSet) || (pwdLastSet === 0 && neverExpires),
    };
  }, { idempotent: true, totalDeadlineMs });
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

/** Allowed difference between the clocks of this server and the domain controller. */
const CLOCK_MARGIN_MS = 10_000;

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
  await auditLogin(sessionUser, 'Local administrator login (break-glass)');
  return session;
}

async function auditLogin(user: SessionUser, details: string): Promise<void> {
  const actor = auditActor(user);
  await logAuditEvent('login', 'system', actor, actor, {
    objectDn: user.dn,
    performedByDn: user.dn,
    details,
    severity: 'info',
  }).catch(err => console.error('[AUTH] Failed to write audit log:', err));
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
 * cannot share one. Returns whether a failure now means a new lockout, and how
 * many failures came before this attempt.
 */
function consumeAccountAttempt(bucket: string): { locksAccount: boolean; earlierFailures: number } {
  const limit = checkAccountRateLimit(bucket);
  if (!limit.allowed) throw new AuthError('locked', { retryAfterSeconds: limit.retryAfterSeconds });
  return {
    locksAccount: recordFailedAccountAttempt(bucket),
    earlierFailures: MAX_ATTEMPTS - limit.remainingAttempts,
  };
}

/**
 * Authenticate user with LDAP, demo account, or local break-glass account.
 * Throws an AuthError when the sign-in is refused. `earlierFailures` counts the
 * failed attempts for this account that the sign-in has cleared.
 */
export async function authenticate(credentials: LoginRequest): Promise<LoginResponse & { earlierFailures?: number }> {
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

    await auditLogin(sessionUser, 'Demo mode login');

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
    const { user, objectSid, denied, refusal } = account;
    const { locksAccount, earlierFailures } = consumeAccountAttempt(user.samAccountName);
    let passwordValid: boolean | null = null;
    let dataCode: string | undefined;
    try {
      // A transient connection, not the service account's one
      passwordValid = await verifyCredentials(user.dn, password, (code) => { dataCode = code; });
    } catch (err) {
      console.error('[AUTH] Directory failed during the password check:', err instanceof Error ? err.message : err);
    }

    if (passwordValid === null) {
      directoryDown = true;
    } else {
      if (!passwordValid || denied) {
        const reason = passwordValid ? denied! : refusalReason(refusal, dataCode);
        await auditLoginFailure(user.samAccountName, reason, user.dn);
        throw new AuthError('invalid', { lockedAccount: locksAccount ? user.samAccountName : undefined });
      }
      recordSuccessfulAccountLogin(user.samAccountName);
      const session = await createSession(user, { objectSid });
      await auditLogin(user, 'User authenticated successfully via password');
      return { ...session, earlierFailures };
    }
  }

  // The local account works only when AD cannot answer or does not have the
  // name. Its own bucket keeps an AD user of the same name from locking it, and
  // the address in it keeps the account usable from other addresses.
  const bucket = `local:${username.trim().toLowerCase()}:${requestContext.getStore()?.ipAddress ?? ''}`;
  const { locksAccount, earlierFailures } = consumeAccountAttempt(bucket);
  const local = await tryLocalLogin(username, password);
  if (local) {
    recordSuccessfulAccountLogin(bucket);
    return { ...local, earlierFailures };
  }
  // A password typed into the name field must not reach the logs.
  const label = `account outside AD (fp ${fingerprintUsername(username)})`;
  await auditLoginFailure(label, directoryDown ? 'Directory unavailable and no matching local account' : 'Account not found');
  throw new AuthError(directoryDown ? 'unavailable' : 'invalid', { lockedAccount: locksAccount ? label : undefined });
}

/**
 * Sign in an AD account without a password, after its passkey was verified.
 * AD never sees this sign-in, so the account state is checked here. A password
 * set after `registeredAt` (ms) ends the use of the passkey.
 */
export async function authenticateWithoutPassword(objectSid: string, registeredAt: number): Promise<LoginResponse> {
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
  if (!(account.passwordSetAt <= registeredAt)) {
    await auditLoginFailure(
      user.samAccountName,
      account.passwordAgeUnknown
        ? 'Passkey sign-in refused: the directory does not tell when the password was set'
        : 'Passkey sign-in refused: the password was set after the passkey was registered, or must be changed',
      user.dn,
    );
    throw new AuthError('outdated');
  }

  const session = await createSession(user, { objectSid });
  await auditLogin(user, 'User authenticated successfully via WebAuthn/Passkey');
  return session;
}

/**
 * The AD account of a session as it is now. Null means that the session is
 * over; any failure to ask AD throws. An unknown password age does not end the
 * session: a service account that cannot read it would block everyone.
 */
async function readSessionAccount(claims: JWTPayload, totalDeadlineMs?: number): Promise<DirectoryAccount | null> {
  if (typeof claims.objectSid !== 'string') return null;
  const account = await findDirectoryAccount({ objectSid: claims.objectSid }, totalDeadlineMs);
  const signedInAt = Number(claims.auth_time ?? claims.iat) * 1000;
  let ended = account ? account.denied : 'Account not found';
  if (account && !ended && !account.passwordAgeUnknown && !(account.passwordSetAt <= signedInAt + CLOCK_MARGIN_MS)) {
    ended = 'The password was set after the sign-in, or must be changed';
  }
  if (!ended) return account;
  console.warn(`[AUTH] Session of ${claims.sub} ended: ${ended}`);
  return null;
}

/**
 * Validate session token
 */
export async function validateSession(token: string, options?: { checkAccount?: boolean }): Promise<SessionUser | null> {
  return (await readSession(token, options))?.user ?? null;
}

/**
 * Validate a session token and return its claims with the user.
 *
 * `checkAccount` reads the account from AD again, for requests that change
 * something. When AD cannot be asked, the session stays and `passwordSetAt` is
 * undefined.
 */
export async function readSession(
  token: string,
  { checkAccount = false }: { checkAccount?: boolean } = {},
): Promise<{ user: SessionUser; claims: JWTPayload; passwordSetAt?: number } | null> {
  // Revocation is by JTI and SQLite-backed; it is checked after the JWT
  // signature.
  const { isJtiBlacklisted } = await import('../utils/token-blacklist');

  try {
    const payload = await verifySessionToken(token);

    // Check if the unique token ID is blacklisted
    const jti = payload.jti as string;
    if (jti && isJtiBlacklisted(jti)) {
      console.log('[AUTH] Token JTI is blacklisted');
      await logAuditEvent('session_invalid', 'system', claimsActor(payload), 'System', {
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

    let user: SessionUser = {
      samAccountName: payload.sub as string,
      displayName: payload.displayName as string,
      dn: payload.dn as string,
      email: payload.email as string,
      role: payload.role as Role,
      permissions: []
    };
    let passwordSetAt: number | undefined;
    if (payload.local === true) {
      const { getLocalUser } = await import('../db/sqlite');
      const record = getLocalUser(user.samAccountName);
      // A replaced account, or a password set after this sign-in, ends the session.
      if (!record || !(Date.parse(record.updatedAt) <= (Number(payload.auth_time ?? payload.iat) + 1) * 1000)) return null;
    } else if (checkAccount) {
      try {
        const account = await readSessionAccount(payload, ACCOUNT_CHECK_DEADLINE_MS);
        if (!account) return null;
        ({ user, passwordSetAt } = account);
      } catch (err) {
        console.error('[AUTH] Directory lookup failed during the session check:', err instanceof Error ? err.message : err);
      }
    }
    // Only a verified session may name the user in the audit log.
    const context = requestContext.getStore();
    if (context) {
      context.performedBy = auditActor(user);
      context.performedByDn = user.dn;
    }
    return { user, claims: payload, passwordSetAt };
  } catch (error) {
    console.error('Session validation error:', error instanceof Error ? error.name : 'Invalid session');
    return null;
  }
}

export { hasPermission } from '../utils/auth-utils';

/** The name for the audit log from the claims of a verified token. */
function claimsActor(claims: JWTPayload): string {
  return auditActor({ samAccountName: claims.sub ?? 'Unknown', displayName: claims.displayName as string | undefined });
}

/**
 * Logout user by invalidating the token's JTI. The route records the event,
 * because it knows the browser.
 */
export async function logout(token: string): Promise<void> {
  try {
    // Only a genuine token may add its JTI to the revocation list.
    const payload = await verifySessionToken(token);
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
    origin.isLocal = true;
  } else {
    let account: DirectoryAccount | null;
    try {
      account = await readSessionAccount(claims);
    } catch (err) {
      console.error('[AUTH] Directory lookup failed during session refresh:', err instanceof Error ? err.message : err);
      throw new AuthError('unavailable');
    }
    if (!account) return null;
    user = account.user;
    origin.objectSid = account.objectSid;
  }

  const refreshed = await createSession(user, origin);
  const { blacklistTokenByJti } = await import('../utils/token-blacklist');
  blacklistTokenByJti(claims.jti as string, claims.exp ? new Date(claims.exp * 1000) : undefined);
  return refreshed;
}

export { extractTokenFromCookieValue } from '../utils/session-token';
