/**
 * LDAP Client Configuration and Management
 * Delegates connection management to LdapConnectionManager for resilient,
 * health-checked, retry-aware LDAP operations.
 */

import { Client } from 'ldapts';
import { LDAPErrorCodes, type LDAPConfig } from '../types';
import { LdapConnectionManager, type LdapOperation, type WithLdapOptions } from './connection-manager';
import { invalidateDirectoryCache } from './list-cache';
import { recordLdapCall, getLdapSlowThresholdMs } from './diagnostics';
import { getRequestId } from '../utils/request-context';

/**
 * Get LDAP configuration from environment variables
 */
export function getLDAPConfig(): LDAPConfig {
  const url = process.env.LDAP_URL;
  const baseDN = process.env.LDAP_BASE_DN;
  const bindDN = process.env.LDAP_BIND_DN;
  const bindPassword = process.env.LDAP_BIND_PASSWORD;
  const searchBase = process.env.LDAP_SEARCH_BASE;

  if (!url || !baseDN || !bindDN || !bindPassword || !searchBase) {
    throw new Error('Missing required LDAP configuration. Please check environment variables.');
  }

  const connectTimeout = process.env.LDAP_CONNECT_TIMEOUT ? parseInt(process.env.LDAP_CONNECT_TIMEOUT, 10) : 5000;
  const timeout = process.env.LDAP_OP_TIMEOUT ? parseInt(process.env.LDAP_OP_TIMEOUT, 10) : 10000;
  const maxRetries = process.env.LDAP_MAX_RETRIES ? parseInt(process.env.LDAP_MAX_RETRIES, 10) : 3;
  const healthCheckIdle = process.env.LDAP_HEALTH_CHECK_IDLE ? parseInt(process.env.LDAP_HEALTH_CHECK_IDLE, 10) : 10000;

  return {
    url,
    baseDN,
    bindDN,
    bindPassword,
    searchBase,
    tlsOptions: {
      rejectUnauthorized: process.env.LDAP_REJECT_UNAUTHORIZED !== 'false',
    },
    connectTimeout,
    timeout,
    maxRetries,
    healthCheckIdle,
  };
}

/**
 * Mask the local part of a bind DN before logging. For UPN-
 * style (`svc-acct@corp.local`) we keep just the first character + domain.
 * For DN-style (`CN=svc-acct,OU=Service Accounts,DC=corp,DC=local`) we drop
 * the CN value and keep the structural suffix so the directory the bind
 * targets is still identifiable in logs.
 */
function maskBindDN(bindDN: string): string {
  if (!bindDN) return bindDN;
  const upnAt = bindDN.indexOf('@');
  if (upnAt > 0 && !bindDN.toUpperCase().startsWith('CN=')) {
    const local = bindDN.slice(0, upnAt);
    const domain = bindDN.slice(upnAt);
    const head = local.length > 0 ? local[0] : '';
    return `${head}***${domain}`;
  }
  if (bindDN.toUpperCase().startsWith('CN=')) {
    const firstComma = bindDN.indexOf(',');
    if (firstComma > 0) {
      return `CN=[redacted]${bindDN.slice(firstComma)}`;
    }
    return 'CN=[redacted]';
  }
  // Unknown shape — show first char only.
  return bindDN.length > 0 ? `${bindDN[0]}***` : '***';
}

// Emit a one-time boot warning when LDAP TLS verification is
// disabled. We log on first config load so it appears alongside the connection
// banner; subsequent calls skip via the seen flag.
let insecureTlsWarned = false;
function warnIfInsecureTls(rejectUnauthorized: boolean): void {
  if (rejectUnauthorized) return;
  if (insecureTlsWarned) return;
  insecureTlsWarned = true;
  console.warn(
    '[LDAP] [WARN] TLS verification DISABLED (LDAP_REJECT_UNAUTHORIZED=false) — ' +
    'bind credentials transit an unverified channel. This is acceptable only with a ' +
    'self-signed/internal AD CA you trust. ' +
    'For a private CA, set NODE_EXTRA_CA_CERTS and turn verification on.'
  );
}

function createRawClient(config: LDAPConfig): Client {
  const rejectUnauthorized = config.tlsOptions?.rejectUnauthorized ?? true;

  warnIfInsecureTls(rejectUnauthorized);

  const safeUrl = config.url.replace(/\/\/.*@/, '//***@');
  console.log('[LDAP] Config loaded:', {
    url: safeUrl,
    bindDN: maskBindDN(config.bindDN),
    rejectUnauthorized,
    connectTimeout: config.connectTimeout,
    timeout: config.timeout,
  });

  return new Client({
    url: config.url,
    tlsOptions: {
      ...config.tlsOptions,
      rejectUnauthorized,
    },
    connectTimeout: config.connectTimeout,
    timeout: config.timeout,
  });
}

/**
 * Verify user credentials by creating a transient connection.
 * This creates a new client, attempts to bind, and immediately disconnects.
 * Not managed by LdapConnectionManager — uses a separate transient connection.
 * False means that the directory refused the password; any other failure throws,
 * so an outage never counts as a wrong password.
 * `onRefused` gets the data code that Active Directory adds to a refusal, such as
 * `52e` for a wrong password or `533` for a disabled account, when there is one.
 */
export async function verifyCredentials(
  dn: string,
  password: string,
  onRefused?: (dataCode: string | undefined) => void,
): Promise<boolean> {
  const config = getLDAPConfig();
  const client = createRawClient(config);

  try {
    await client.bind(dn, password);
    return true;
  } catch (err) {
    console.error('[LDAP] Verify credentials bind failed:', err instanceof Error ? err.name : 'bind failed');
    if ((err as { code?: unknown } | null)?.code === LDAPErrorCodes.INVALID_CREDENTIALS) {
      onRefused?.(/\bdata ([0-9a-f]{1,8})\b/i.exec(err instanceof Error ? err.message : '')?.[1].toLowerCase());
      return false;
    }
    throw err;
  } finally {
    try { await client.unbind(); } catch { }
  }
}

/**
 * Execute an LDAP operation with automatic health check, reconnection, and retry.
 * This is the primary API for all service-layer LDAP operations.
 * The calling service never sees stale connections — resilience is transparent.
 *
 * Pass `{ idempotent: true }` for reads (client.search) so the
 * retry loop can recover them on transient errors. Omit (defaults to
 * non-idempotent) for writes — those are never repeated once they have started,
 * to avoid double-applied modifies. An operation that reads and then writes must
 * check its second argument before the write (see LdapOperation).
 */
export async function withLdap<T>(
  operation: LdapOperation<T>,
  options?: WithLdapOptions,
): Promise<T> {
  const manager = LdapConnectionManager.getInstance();
  const idempotent = !!options?.idempotent;
  const start = Date.now();

  let result: T;
  try {
    result = await manager.withLdap(operation, options);
  } catch (error) {
    // A write that failed with a timeout may still have been applied, so a
    // cached list can be out of date.
    if (!idempotent) invalidateDirectoryCache();

    // This is the single choke point every service's LDAP call
    // passes through, so it's where we record "how long did the caller
    // actually wait" — across all internal retries — for the diagnostics
    // page. Recording happens
    // AFTER the outcome is known and must never itself throw or add
    // meaningful latency: the in-memory counters are pure arithmetic, and
    // the SQLite write only fires on the (rare) slow/error path.
    const elapsed = Date.now() - start;
    const errorName = error instanceof Error ? error.name : String(error);
    const outcome = errorName === 'TotalDeadlineExceededError' ? 'timeout' : 'error';
    recordLdapCall(elapsed, idempotent, outcome, errorName);
    if (elapsed >= getLdapSlowThresholdMs() || outcome === 'timeout') {
      // Lazy import: only touch the SQLite module on the slow/error path so
      // the common fast-success path never pulls better-sqlite3 into the
      // hot call stack.
      const { recordSlowOperation } = await import('../db/diagnostics');
      recordSlowOperation({ durationMs: elapsed, idempotent, outcome, errorName, requestId: getRequestId() });
    }
    throw error;
  }

  const elapsed = Date.now() - start;
  recordLdapCall(elapsed, idempotent, 'ok');
  if (elapsed >= getLdapSlowThresholdMs()) {
    // Succeeded, but slow enough that a reverse proxy could have already
    // given up and answered the user with its own timeout page.
    const { recordSlowOperation } = await import('../db/diagnostics');
    recordSlowOperation({ durationMs: elapsed, idempotent, outcome: 'ok', requestId: getRequestId() });
  }

  // Any successful write invalidates the directory list cache in one
  // place — services never need to remember to do it per-mutation. Reads pass
  // `{ idempotent: true }` and skip this.
  if (!idempotent) {
    invalidateDirectoryCache();
  }
  return result;
}

/**
 * Count entries matching a filter WITHOUT transferring attribute payloads.
 * `1.1` is the standard "no attributes" selector (RFC 4511 §4.5.1), so each
 * entry comes back as a bare DN — 50-100x less data than a full dump. Used by
 * dashboard stats so counting users never loads the whole directory into
 * memory.
 */
export async function countEntries(searchBase: string, filter: string): Promise<number> {
  return withLdap(async (client) => {
    const { searchEntries } = await client.search(searchBase, {
      filter,
      scope: 'sub',
      attributes: ['1.1'],
      paged: true,
    });
    return searchEntries.length;
  }, { idempotent: true });
}

/**
 * Disconnect the service account connection gracefully.
 * Used for shutdown scenarios.
 */
export async function disconnectServiceAccount(): Promise<void> {
  const manager = LdapConnectionManager.getInstance();
  await manager.disconnect();
}