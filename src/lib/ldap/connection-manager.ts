/**
 * LDAP Connection Manager
 * Provides health-checked, mutex-guarded LDAP connections with error-classified retry.
 *
 * Rules:
 *   - A failed client leaves its slot at once, but the manager closes its socket
 *     only when no other operation uses it. ldapts itself closes a shared socket
 *     when one request on it times out, so any operation can lose its connection.
 *     A write that was sent by then reports that its result is unknown.
 *   - Writes (add/modify/del/modifyDN) are NOT freely retried. Retrying a
 *     write that the server already applied surfaces as EntryAlreadyExists /
 *     ConstraintViolation. Callers explicitly opt in to retry via
 *     `{ idempotent: true }` for searches.
 *   - A proactive Root-DSE keep-alive ping detects half-open sockets
 *     before the next user request hits the same dead socket.
 *   - The total retry budget is bounded by a wall-clock deadline so the
 *     reverse proxy never times out before withLdap gives up.
 *   - ldapts cannot abort a request, so a per-attempt timeout drops the client and
 *     aborts the signal that the operation received. A multi-step operation checks
 *     that signal before it writes, because ldapts would send the write even then.
 *   - Every log line carries the per-request id from AsyncLocalStorage
 *     so a failed request can be traced back to the socket event that caused it.
 *   - The manager owns a bounded round-robin pool of clients (size
 *     LDAP_POOL_SIZE, default 3, clamped to [1, 8]). Each slot has its own
 *     lifecycle (client, connectingPromise, in-flight count, health). Round-robin
 *     skips slots that are mid-reconnect; the retry path of withLdap prefers a
 *     DIFFERENT slot from the one that just failed so a partially-broken socket
 *     doesn't trap us in a retry loop on itself. Progressive (paged) searches
 *     can pin a slot for the lifetime of the cookie via acquirePinned().
 *
 * DEBUG: Set LDAP_DEBUG=1 env var for verbose connection lifecycle logging.
 */

import { Client } from 'ldapts';
import { getLDAPConfig } from './client';
import type { LDAPConfig } from '../types';
import { classifyLdapError, DEFAULT_RETRY_CONFIG, DirectoryError, WRITE_RESULT_UNKNOWN, type RetryConfig } from './errors';
import { getRequestId } from '../utils/request-context';

const DEBUG = process.env.LDAP_DEBUG === '1' || process.env.LDAP_DEBUG === 'true';

function debug(msg: string) {
  if (DEBUG) {
    console.log(`[LDAP-DEBUG req=${getRequestId()}] ${new Date().toISOString()} ${msg}`);
  }
}

/** Prefix string for non-debug `[LDAP-CONN]` log lines. */
function tag(clientIndex?: number): string {
  if (clientIndex === undefined) {
    return `[LDAP-CONN req=${getRequestId()}]`;
  }
  return `[LDAP-CONN req=${getRequestId()} c=${clientIndex}]`;
}

/**
 * Sentinel error name set when the total wall-clock deadline elapses while
 * withLdap is still retrying. Callers (or the API layer) may use this to
 * surface a more specific "directory slow" message.
 */
const TOTAL_DEADLINE_ERROR_NAME = 'TotalDeadlineExceededError';

/**
 * Default per-call wall-clock budget if LDAP_TOTAL_DEADLINE_MS isn't set.
 *
 * A reverse proxy ends a request that it considers stuck and returns its own
 * HTML error page. 15s stays comfortably under a typical proxy timeout, so
 * `withLdap` gives up first and the user sees the app's own JSON error, which
 * the UI can render. Operators with a known-slow directory can raise it via
 * LDAP_TOTAL_DEADLINE_MS (and must then raise the proxy timeout to match).
 */
const DEFAULT_TOTAL_DEADLINE_MS = 15_000;

/** Default proactive keep-alive ping interval. */
const DEFAULT_KEEPALIVE_INTERVAL_MS = 90_000;

/** Default pool size, clamped [1, 8]. */
const DEFAULT_POOL_SIZE = 3;
const MIN_POOL_SIZE = 1;
const MAX_POOL_SIZE = 8;

/**
 * Per-call options for `withLdap`.
 *
 * The defaults are intentionally conservative: `idempotent: false` means we
 * retry only when no usable connection was found, so nothing has been sent yet.
 */
export type WithLdapOptions = {
  /**
   * True for searches and other idempotent reads (safe to retry on any
   * retryable error). False (default) for add/modify/del/modifyDN: a blind
   * retry of a write that the server already applied surfaces as
   * EntryAlreadyExists / ConstraintViolation and confuses the caller, so a
   * write is never repeated once it has started.
   */
  idempotent?: boolean;
  /**
   * Override per-call wall-clock deadline (ms). Defaults to
   * LDAP_TOTAL_DEADLINE_MS env or 15_000ms — chosen to stay below typical
   * reverse-proxy 30s timeouts so withLdap throws before the proxy does.
   */
  totalDeadlineMs?: number;
};

/**
 * An operation for `withLdap`. `signal` is aborted when the attempt was given up.
 * An operation that reads first must call `signal.throwIfAborted()` right before
 * it writes, or the write could still happen after a failure was reported.
 */
export type LdapOperation<T> = (client: Client, signal: AbortSignal) => Promise<T>;

/**
 * One slot in the pool. Each slot owns its own client lifecycle so
 * that a failure on one socket only drops/recreates that socket — others keep
 * serving traffic concurrently.
 */
interface PooledClient {
  readonly index: number;
  client: Client | null;
  connectingPromise: Promise<void> | null;
  /** How many ops are currently awaiting a result on this slot. */
  inFlightCount: number;
  lastConnectedAt: Date | null;
  lastOperationAt: Date | null;
  lastUsed: number;
  healthCheckFailures: number;
  connectionAttempts: number;
  /** If true, slot is taken out of round-robin (paged stream pinned to it). */
  pinned: boolean;
}

/** Handle returned by acquirePinned; release MUST be called to free the slot. */
export interface PinnedHandle {
  readonly client: Client;
  readonly index: number;
  /** Pass true after a failure, so that the connection is not used again. */
  release(discard?: boolean): void;
}

/** Settle like `work`, or reject after `ms`. `work` itself cannot be aborted and keeps running. */
function withTimeout<T>(work: Promise<T>, ms: number, makeError: () => Error): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(makeError()), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

class LdapConnectionManager {
  private static instance: LdapConnectionManager | null = null;
  private readonly config: LDAPConfig;
  private readonly retryConfig: RetryConfig;
  private disconnecting: boolean = false;

  /** The pool. Fixed-size array, allocated once in the constructor. */
  private readonly pool: PooledClient[];
  /** Monotonic counter used for round-robin selection. */
  private rrIndex: number = 0;

  /** Operations and pinned streams per client. The last one closes a client that has left its slot. */
  private readonly clientUsers = new WeakMap<Client, number>();

  /** Cached default total deadline (parsed once from env). */
  private readonly totalDeadlineDefault: number;

  /** Handle for the background keep-alive timer (null until first bind). */
  private keepAliveTimer: NodeJS.Timeout | null = null;

  /** Cached keep-alive interval (parsed once from env). */
  private readonly keepAliveIntervalMs: number;

  /** Rotating cursor for the keep-alive pinger (one slot per tick). */
  private keepAliveCursor: number = 0;

  private constructor() {
    this.config = getLDAPConfig();
    this.retryConfig = {
      ...DEFAULT_RETRY_CONFIG,
      maxRetries: this.config.maxRetries ?? DEFAULT_RETRY_CONFIG.maxRetries,
    };
    const envDeadline = process.env.LDAP_TOTAL_DEADLINE_MS;
    const parsedDeadline = envDeadline ? Number(envDeadline) : NaN;
    this.totalDeadlineDefault =
      Number.isFinite(parsedDeadline) && parsedDeadline > 0
        ? parsedDeadline
        : DEFAULT_TOTAL_DEADLINE_MS;

    const envKeepAlive = process.env.LDAP_KEEPALIVE_INTERVAL_MS;
    const parsedKeepAlive = envKeepAlive ? Number(envKeepAlive) : NaN;
    this.keepAliveIntervalMs =
      Number.isFinite(parsedKeepAlive) && parsedKeepAlive > 0
        ? parsedKeepAlive
        : DEFAULT_KEEPALIVE_INTERVAL_MS;

    // Parse and clamp pool size.
    const envPool = process.env.LDAP_POOL_SIZE;
    const parsedPool = envPool ? Number(envPool) : NaN;
    const poolSize = Number.isFinite(parsedPool) && parsedPool > 0
      ? Math.min(MAX_POOL_SIZE, Math.max(MIN_POOL_SIZE, Math.floor(parsedPool)))
      : DEFAULT_POOL_SIZE;

    this.pool = [];
    for (let i = 0; i < poolSize; i++) {
      this.pool.push({
        index: i,
        client: null,
        connectingPromise: null,
        inFlightCount: 0,
        lastConnectedAt: null,
        lastOperationAt: null,
        lastUsed: 0,
        healthCheckFailures: 0,
        connectionAttempts: 0,
        pinned: false,
      });
    }

    debug(`Manager created. URL: ${this.config.url}, BindDN: ${this.config.bindDN}, poolSize=${poolSize}, totalDeadline=${this.totalDeadlineDefault}ms, keepAlive=${this.keepAliveIntervalMs}ms`);
  }

  static getInstance(): LdapConnectionManager {
    if (!LdapConnectionManager.instance) {
      LdapConnectionManager.instance = new LdapConnectionManager();
    }
    return LdapConnectionManager.instance;
  }

  private async doConnect(slot: PooledClient): Promise<void> {
    slot.connectionAttempts++;
    const attemptNum = slot.connectionAttempts;
    debug(`doConnect(c=${slot.index}) attempt #${attemptNum} starting...`);

    const client = new Client({
      url: this.config.url,
      tlsOptions: this.config.tlsOptions ?? undefined,
      connectTimeout: this.config.connectTimeout ?? 5000,
      timeout: this.config.timeout ?? 10000,
    });

    const connectStart = Date.now();
    try {
      debug(`doConnect(c=${slot.index}) calling bind()...`);
      await client.bind(this.config.bindDN, this.config.bindPassword);
      slot.client = client;
      slot.lastConnectedAt = new Date();
      const elapsed = Date.now() - connectStart;
      console.log(`${tag(slot.index)} Connected and bound to ${this.config.url} in ${elapsed}ms (attempt #${attemptNum})`);
      debug(`doConnect(c=${slot.index}) success in ${elapsed}ms`);

      // Arm the proactive keep-alive timer on the first successful
      // bind. The timer is manager-scoped (single instance, rotates over
      // slots) so re-arming on subsequent binds is a no-op.
      this.startKeepAlive();
    } catch (error) {
      slot.client = null;
      const elapsed = Date.now() - connectStart;
      const errMsg = error instanceof Error ? error.message : String(error);
      const errName = error instanceof Error ? error.name : 'Unknown';
      console.error(`${tag(slot.index)} Bind failed after ${elapsed}ms (attempt #${attemptNum}): ${errName}: ${errMsg}`);
      debug(`doConnect(c=${slot.index}) FAILED after ${elapsed}ms: ${errName}: ${errMsg}`);
      try { await client.unbind(); } catch { /* best effort */ }
      throw error;
    }
  }

  private async connectSlot(slot: PooledClient): Promise<void> {
    if (slot.connectingPromise) {
      debug(`connectSlot(c=${slot.index}) waiting for existing connection attempt...`);
      await slot.connectingPromise;
      return;
    }

    slot.connectingPromise = this.doConnect(slot);

    try {
      await slot.connectingPromise;
    } finally {
      slot.connectingPromise = null;
    }
  }

  private async performHealthCheck(slot: PooledClient): Promise<boolean> {
    if (!slot.client) {
      debug(`performHealthCheck(c=${slot.index}) → false (no client)`);
      return false;
    }

    const start = Date.now();
    try {
      debug(`performHealthCheck(c=${slot.index}) → starting Root DSE search...`);
      await slot.client.search('', {
        filter: '(objectClass=*)',
        scope: 'base',
        attributes: ['objectClass'],
        sizeLimit: 1,
        timeLimit: 5,
      });
      const elapsed = Date.now() - start;
      debug(`performHealthCheck(c=${slot.index}) → healthy (${elapsed}ms)`);
      slot.healthCheckFailures = 0;
      return true;
    } catch (error) {
      const elapsed = Date.now() - start;
      slot.healthCheckFailures++;
      const errMsg = error instanceof Error ? error.message : String(error);
      const errName = error instanceof Error ? error.name : 'Unknown';
      console.log(`${tag(slot.index)} Health check FAILED after ${elapsed}ms (failure #${slot.healthCheckFailures}): ${errName}: ${errMsg}`);
      debug(`performHealthCheck(c=${slot.index}) → FAILED: ${errName}: ${errMsg}`);
      return false;
    }
  }

  /**
   * Arm the background keep-alive timer. Fires every
   * `keepAliveIntervalMs` ms and pings ONE slot per tick (the least-recently
   * used one), rotating through the pool so each client sees a pulse roughly
   * every `interval * poolSize` ms. Pinging every client every interval
   * triples directory load with no benefit.
   *
   * On keep-alive failure we deliberately do NOT auto-heal — the goal is early
   * detection. The next user-driven `withLdap` call will trigger reconnect via
   * the existing retry path.
   */
  private startKeepAlive(): void {
    if (this.keepAliveTimer) return;
    debug(`startKeepAlive() arming timer @ ${this.keepAliveIntervalMs}ms`);

    this.keepAliveTimer = setInterval(() => {
      // Fire-and-forget; errors are swallowed below.
      void this.runKeepAlivePing();
    }, this.keepAliveIntervalMs);

    // Don't keep the event loop alive for this background timer.
    if (typeof this.keepAliveTimer.unref === 'function') {
      this.keepAliveTimer.unref();
    }
  }

  /**
   * Pick the next connected slot for the keep-alive cursor. Returns
   * null if no slot currently holds a client (nothing to keep alive).
   */
  private pickKeepAliveSlot(): PooledClient | null {
    // Prefer the least-recently-used connected slot. Falls back to the cursor
    // round-robin if multiple slots tie (e.g. all fresh).
    let candidate: PooledClient | null = null;
    let oldest = Infinity;
    for (const slot of this.pool) {
      if (!slot.client) continue;
      const lu = slot.lastUsed || (slot.lastConnectedAt?.getTime() ?? 0);
      if (lu < oldest) {
        oldest = lu;
        candidate = slot;
      }
    }
    if (candidate) return candidate;

    // Fallback: rotate cursor in case multiple slots have lastUsed=0.
    for (let i = 0; i < this.pool.length; i++) {
      const slot = this.pool[(this.keepAliveCursor + i) % this.pool.length];
      if (slot.client) {
        this.keepAliveCursor = (slot.index + 1) % this.pool.length;
        return slot;
      }
    }
    return null;
  }

  private async runKeepAlivePing(): Promise<void> {
    if (this.disconnecting) return;
    const slot = this.pickKeepAliveSlot();
    if (!slot) return;
    try {
      await this.withLdapOnSlot(
        slot,
        async client => {
          await client.search('', {
            filter: '(objectClass=*)',
            scope: 'base',
            attributes: ['vendorName'],
            sizeLimit: 1,
            timeLimit: 5,
          });
        },
        // The keep-alive itself is idempotent and bounded to a short
        // deadline so a slow/dead socket can't tie up the background timer.
        { idempotent: true, totalDeadlineMs: 5_000 },
      );
      debug(`runKeepAlivePing(c=${slot.index}) ok`);
    } catch (error) {
      const errName = error instanceof Error ? error.name : 'Unknown';
      const errMsg = error instanceof Error ? error.message : String(error);
      console.log(`${tag(slot.index)} keep-alive failed: ${errName}: ${errMsg}`);
    }
  }

  /**
   * Round-robin pick of a healthy slot. Skips slots that are pinned
   * or currently mid-reconnect. If all slots are mid-reconnect, awaits the
   * fastest one (the first connectingPromise we find in cursor order). If all
   * slots are pinned, falls back to round-robin including pinned ones — that
   * degrades to one shared client at worst, never deadlocks.
   */
  private async acquireSlot(avoidIndex?: number): Promise<PooledClient> {
    if (this.disconnecting) {
      throw new Error('Connection manager is shutting down');
    }

    const n = this.pool.length;

    // First pass: pick a non-pinned, non-connecting slot in round-robin order,
    // preferring one that is not `avoidIndex`.
    let firstConnecting: PooledClient | null = null;
    for (let i = 0; i < n; i++) {
      const idx = (this.rrIndex + i) % n;
      const slot = this.pool[idx];
      if (slot.pinned) continue;
      if (slot.connectingPromise) {
        if (!firstConnecting) firstConnecting = slot;
        continue;
      }
      if (avoidIndex !== undefined && slot.index === avoidIndex && n > 1) {
        // Save this as a fallback but try to find another first.
        continue;
      }
      this.rrIndex = (idx + 1) % n;
      return await this.prepareSlot(slot);
    }

    // Second pass (only matters if avoidIndex skipped the only non-pinned slot):
    // accept the avoided index if it's the only one available.
    if (avoidIndex !== undefined) {
      for (let i = 0; i < n; i++) {
        const idx = (this.rrIndex + i) % n;
        const slot = this.pool[idx];
        if (slot.pinned) continue;
        if (slot.connectingPromise) continue;
        this.rrIndex = (idx + 1) % n;
        return await this.prepareSlot(slot);
      }
    }

    // All non-pinned slots are mid-reconnect. Wait on the first we found.
    if (firstConnecting) {
      debug(`acquireSlot() all non-pinned slots mid-reconnect; waiting on c=${firstConnecting.index}`);
      try { await firstConnecting.connectingPromise; } catch { /* fall through to prepare */ }
      return await this.prepareSlot(firstConnecting);
    }

    // Degenerate case: every slot is pinned. Fall back to round-robin over
    // ALL slots (better than deadlocking — worst case is one shared socket).
    const idx = this.rrIndex % n;
    this.rrIndex = (idx + 1) % n;
    debug(`acquireSlot() all slots pinned; falling back to c=${idx}`);
    return await this.prepareSlot(this.pool[idx]);
  }

  /**
   * Ensure a specific slot is connected and healthy.
   */
  private async prepareSlot(slot: PooledClient): Promise<PooledClient> {
    if (this.disconnecting) {
      throw new Error('Connection manager is shutting down');
    }

    if (slot.connectingPromise) {
      debug(`prepareSlot(c=${slot.index}) waiting for existing connection attempt...`);
      await slot.connectingPromise;
      if (slot.client) return slot;
      throw new Error('Failed to establish LDAP connection');
    }

    // ldapts opens a new socket by itself when the old one is gone, but it does
    // not bind again, so a client without a live socket must never be used.
    if (slot.client && !slot.client.isConnected) {
      console.log(`${tag(slot.index)} Connection was lost, reconnecting...`);
      slot.client = null;
    }

    if (slot.client) {
      const now = Date.now();
      const idleTime = now - (slot.lastOperationAt?.getTime() ?? 0);
      const idleThreshold = this.config.healthCheckIdle ?? 10000;

      if (idleTime > idleThreshold) {
        debug(`prepareSlot(c=${slot.index}) running health check (idle for ${idleTime}ms)...`);
        // The check counts as a use of the client, so that releaseClient closes
        // a failed one, but only after any operation that is still running on it.
        const checked = slot.client;
        this.retainClient(checked);
        const healthy = await this.performHealthCheck(slot);
        if (!healthy) this.dropClient(slot, checked);
        this.releaseClient(slot, checked);
        if (healthy) {
          debug(`prepareSlot(c=${slot.index}) → existing connection is healthy`);
          return slot;
        }
        console.log(`${tag(slot.index)} Health check failed, reconnecting...`);
      } else {
        debug(`prepareSlot(c=${slot.index}) → bypassing health check (recently active, idle for ${idleTime}ms)`);
        return slot;
      }
    }

    // A concurrent call may have replaced the client during the health check.
    if (!slot.client) {
      debug(`prepareSlot(c=${slot.index}) no client, connecting...`);
      await this.connectSlot(slot);
    }

    if (!slot.client) {
      throw new Error('Failed to establish LDAP connection');
    }
    debug(`prepareSlot(c=${slot.index}) → new connection established`);
    return slot;
  }

  /**
   * Public: returns a ready Client from the pool. Kept for API compatibility.
   * Callers SHOULD prefer `withLdap` (which handles retry, deadlines, and
   * in-flight bookkeeping). Direct callers (progressive-search) use this for
   * long-lived paged streams via the pinned-handle path.
   */
  async ensureConnected(): Promise<Client> {
    const slot = await this.acquireSlot();
    if (!slot.client) {
      throw new Error('Failed to establish LDAP connection');
    }
    return slot.client;
  }

  /**
   * Acquire a pinned slot for the lifetime of a long-running paged
   * stream (RFC 2696 cookie is bound to one socket). The slot is removed from
   * round-robin until `release()` is called. If pinning would exhaust the
   * pool, the implementation still returns a slot (round-robin over all),
   * which degrades to one shared socket rather than deadlocking.
   */
  async acquirePinned(): Promise<PinnedHandle> {
    const slot = await this.acquireSlot();
    slot.pinned = true;
    const client = slot.client;
    if (!client) {
      slot.pinned = false;
      throw new Error('Failed to establish LDAP connection');
    }
    this.retainClient(client);
    debug(`acquirePinned() pinned c=${slot.index}`);

    let released = false;
    return {
      client,
      index: slot.index,
      release: (discard = false) => {
        if (released) return;
        released = true;
        slot.pinned = false;
        if (discard) this.dropClient(slot, client);
        this.releaseClient(slot, client);
        debug(`acquirePinned() released c=${slot.index}`);
      },
    };
  }

  /**
   * Run an LDAP operation with health-checked connection, retry, and a hard
   * wall-clock deadline:
   *
   *   - `options.idempotent = true`  → retry on any retryable error, up to
   *     `retryConfig.maxRetries` total attempts. Use for searches.
   *   - `options.idempotent = false` → DEFAULT. One retry, and only when
   *     getting a connection failed. Once the operation has started nothing is
   *     repeated, because the server may have already committed the write. A
   *     timeout or a lost connection then throws a DirectoryError that says
   *     the result is unknown; an error that the server sent is kept.
   *
   * The whole loop is bounded by `options.totalDeadlineMs` so the reverse
   * proxy never times out before we give up. On retry we prefer a DIFFERENT
   * slot from the pool so a partially-broken socket doesn't trap
   * us in a retry loop on itself.
   */
  async withLdap<T>(
    operation: LdapOperation<T>,
    options?: WithLdapOptions,
  ): Promise<T> {
    return this.withLdapInternal(operation, options, undefined);
  }

  /** Variant that uses one given slot for the duration of the call. */
  private async withLdapOnSlot<T>(
    slot: PooledClient,
    operation: LdapOperation<T>,
    options?: WithLdapOptions,
  ): Promise<T> {
    return this.withLdapInternal(operation, options, slot);
  }

  private async withLdapInternal<T>(
    operation: LdapOperation<T>,
    options: WithLdapOptions | undefined,
    fixedSlot: PooledClient | undefined,
  ): Promise<T> {
    const idempotent = options?.idempotent ?? false;
    const totalDeadlineMs = options?.totalDeadlineMs ?? this.totalDeadlineDefault;
    const opStart = Date.now();
    const deadlineAt = opStart + totalDeadlineMs;
    let lastError: unknown = null;
    let lastSlotIndex: number | undefined;

    const deadlineError = () => {
      const error = new Error(`LDAP operation exceeded total deadline of ${totalDeadlineMs}ms`);
      error.name = TOTAL_DEADLINE_ERROR_NAME;
      return error;
    };

    // For non-idempotent operations we allow at most ONE narrow retry; for
    // idempotent ones we honour the configured retry budget.
    const maxAttempts = idempotent ? this.retryConfig.maxRetries + 1 : 2;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      // Bail before issuing another attempt if the wall-clock budget
      // is already exhausted (or trivially close to it).
      const remainingBudget = deadlineAt - Date.now();
      if (remainingBudget <= 0) {
        const totalErr = deadlineError();
        console.error(`${tag(lastSlotIndex)} ${totalErr.message} (lastError=${lastError instanceof Error ? lastError.message : String(lastError)})`);
        throw totalErr;
      }

      let inFlightSlot: PooledClient | null = null;
      let usedClient: Client | null = null;
      const attemptAbort = new AbortController();
      try {
        debug(`withLdap() attempt ${attempt + 1}/${maxAttempts} — acquiring slot... (idempotent=${idempotent}, remainingBudget=${remainingBudget}ms)`);
        // On retry, prefer a different slot from the one that just failed.
        const slot = await withTimeout(
          fixedSlot ? this.prepareSlot(fixedSlot) : this.acquireSlot(attempt > 0 ? lastSlotIndex : undefined),
          remainingBudget,
          deadlineError,
        );
        lastSlotIndex = slot.index;
        const client = slot.client;
        if (!client) {
          throw new Error('Failed to establish LDAP connection');
        }
        usedClient = client;

        // The per-attempt timeout is bounded by both the configured client
        // timeout AND the global budget that is left after the slot is ready.
        // The 15s default leaves room for a slow directory server.
        const configuredOp = this.config.timeout ?? 15_000;
        const opTimeout = Math.max(1, Math.min(configuredOp, deadlineAt - Date.now()));

        debug(`withLdap(c=${slot.index}) running operation with ${opTimeout}ms timeout...`);
        slot.lastOperationAt = new Date();
        slot.lastUsed = Date.now();

        // Count this operation BEFORE await so that a peer that fails on the
        // same socket sees the live work and does not close it.
        slot.inFlightCount++;
        this.retainClient(client);
        inFlightSlot = slot;

        const result = await withTimeout(operation(client, attemptAbort.signal), opTimeout, () => {
          const timeoutError = new Error(`LDAP operation timed out after ${opTimeout}ms`);
          attemptAbort.abort(timeoutError);
          return timeoutError;
        });

        const elapsed = Date.now() - opStart;
        debug(`withLdap(c=${slot.index}) operation succeeded in ${elapsed}ms`);
        return result;
      } catch (error) {
        lastError = error;
        const elapsed = Date.now() - opStart;
        const classification = classifyLdapError(error);

        const errName = error instanceof Error ? error.name : 'Unknown';
        const errMsg = error instanceof Error ? error.message : String(error);
        debug(`withLdap() caught error on attempt ${attempt + 1} (c=${lastSlotIndex}): ${errName}: ${errMsg} (classification=${classification}, elapsed=${elapsed}ms)`);

        // Drop ONLY the connection that just failed, for writes too. After a
        // timeout the abandoned operation may still use it. The next call on
        // this slot connects and binds again.
        if (
          inFlightSlot && usedClient &&
          (attemptAbort.signal.aborted || classification === 'retryable' || !usedClient.isConnected)
        ) {
          this.dropClient(inFlightSlot, usedClient);
        }

        // Without an answer from the server (which has a numeric result code) the
        // write may have been applied. ldapts has its own timer per request, which
        // usually fires before ours and also ends the other requests on the socket.
        const answered = typeof (error as { code?: unknown } | null)?.code === 'number';
        const lostConnection = classification === 'retryable' && !answered;
        if (!idempotent && inFlightSlot && (lostConnection || /operation timed out/i.test(errMsg))) {
          console.error(`${tag(lastSlotIndex)} Write got no answer, its result is unknown: ${errName}: ${errMsg}`);
          throw new DirectoryError(WRITE_RESULT_UNKNOWN, { cause: error });
        }

        if (classification !== 'retryable') {
          console.error(`${tag(lastSlotIndex)} Non-retryable error (${classification}): ${errName}: ${errMsg}`);
          throw error;
        }

        // A write is repeated only when it never started. This one was refused by
        // the server (busy, unavailable, not bound), but an operation can have
        // several steps, and an earlier one may already be applied.
        if (!idempotent && inFlightSlot) {
          console.error(`${tag(lastSlotIndex)} Non-idempotent op already started, NOT retrying to avoid double-apply. ${errName}: ${errMsg}`);
          throw error;
        }
        if (attempt + 1 >= maxAttempts) {
          console.error(`${tag(lastSlotIndex)} All ${attempt + 1} attempts exhausted after ${elapsed}ms. Last error: ${errName}: ${errMsg}`);
          throw error;
        }
        console.log(`${tag(lastSlotIndex)} Retryable error on attempt ${attempt + 1}/${maxAttempts}: ${errName}: ${errMsg}`);

        // Bail before sleeping if even the backoff would push us past
        // the deadline; throwing a deadline error here is more honest than
        // sleeping and then doing the same check at the top of the loop.
        const baseDelay = this.retryConfig.baseDelayMs * Math.pow(2, attempt);
        const jitter = Math.random() * this.retryConfig.jitterMs;
        const delay = Math.min(baseDelay + jitter, this.retryConfig.maxDelayMs + this.retryConfig.jitterMs);

        const budgetAfterSleep = deadlineAt - (Date.now() + delay);
        if (budgetAfterSleep <= 0) {
          const totalErr = deadlineError();
          console.error(`${tag(lastSlotIndex)} ${totalErr.message} (would-sleep=${Math.round(delay)}ms, lastError=${errName}: ${errMsg})`);
          throw totalErr;
        }

        debug(`withLdap() retry ${attempt + 1} in ${Math.round(delay)}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      } finally {
        if (inFlightSlot && usedClient) {
          inFlightSlot.inFlightCount = Math.max(0, inFlightSlot.inFlightCount - 1);
          this.releaseClient(inFlightSlot, usedClient);
        }
      }
    }

    throw lastError ?? new Error('Operation failed after retries');
  }

  async disconnect(): Promise<void> {
    this.disconnecting = true;
    debug(`disconnect() called`);

    // Stop the keep-alive timer so we don't hold the event loop open.
    if (this.keepAliveTimer) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }

    // Tear down every slot, also with operations in flight: the process is
    // ending anyway.
    for (const slot of this.pool) {
      const old = slot.client;
      slot.client = null;
      if (old) {
        try {
          await old.unbind();
        } catch {
          debug(`disconnect(c=${slot.index}) unbind failed (expected during shutdown)`);
        }
      }
    }

    console.log(`${tag()} Disconnected (pool size=${this.pool.length})`);
  }

  /**
   * Take a failed client out of its slot; the next prepareSlot() connects and
   * binds a new one. The caller still holds the client, and releaseClient()
   * closes it when the last user is done.
   */
  private dropClient(slot: PooledClient, client: Client): void {
    // Another operation has already replaced it.
    if (slot.client !== client) return;

    console.log(`${tag(slot.index)} Dropping failed connection (inFlight=${slot.inFlightCount})`);
    slot.client = null;
  }

  private retainClient(client: Client): void {
    this.clientUsers.set(client, (this.clientUsers.get(client) ?? 0) + 1);
  }

  /** End one use of a client. The last user of a client that has left its slot closes it. */
  private releaseClient(slot: PooledClient, client: Client): void {
    const users = (this.clientUsers.get(client) ?? 1) - 1;
    this.clientUsers.set(client, users);
    if (users === 0 && slot.client !== client) {
      void client.unbind().catch(() => {
        debug(`releaseClient(c=${slot.index}) unbind of old client failed (expected)`);
      });
    }
  }

  /**
   * Get diagnostic information about the connection state.
   * Used by /api/ldap-debug endpoint.
   */
  getDiagnosticInfo(): {
    hasClient: boolean;
    isConnecting: boolean;
    isDisconnecting: boolean;
    connectionAttempts: number;
    healthCheckFailures: number;
    lastConnectedAt: Date | null;
    lastOperationAt: Date | null;
    ldapUrl: string;
    bindDN: string;
    inFlightCount: number;
    totalDeadlineMs: number;
    keepAliveIntervalMs: number;
    poolSize: number;
    perClient: Array<{
      index: number;
      hasClient: boolean;
      isConnecting: boolean;
      inFlightCount: number;
      lastConnectedAt: Date | null;
      lastOperationAt: Date | null;
      healthCheckFailures: number;
      connectionAttempts: number;
      pinned: boolean;
    }>;
  } {
    // Aggregate counters across the pool; the per-client breakdown is in
    // `perClient`.
    let hasClient = false;
    let isConnecting = false;
    let totalAttempts = 0;
    let totalHealthFailures = 0;
    let totalInFlight = 0;
    let mostRecentConnect: Date | null = null;
    let mostRecentOp: Date | null = null;

    const perClient = this.pool.map(slot => {
      if (slot.client) hasClient = true;
      if (slot.connectingPromise) isConnecting = true;
      totalAttempts += slot.connectionAttempts;
      totalHealthFailures += slot.healthCheckFailures;
      totalInFlight += slot.inFlightCount;
      if (slot.lastConnectedAt && (!mostRecentConnect || slot.lastConnectedAt > mostRecentConnect)) {
        mostRecentConnect = slot.lastConnectedAt;
      }
      if (slot.lastOperationAt && (!mostRecentOp || slot.lastOperationAt > mostRecentOp)) {
        mostRecentOp = slot.lastOperationAt;
      }
      return {
        index: slot.index,
        hasClient: !!slot.client,
        isConnecting: !!slot.connectingPromise,
        inFlightCount: slot.inFlightCount,
        lastConnectedAt: slot.lastConnectedAt,
        lastOperationAt: slot.lastOperationAt,
        healthCheckFailures: slot.healthCheckFailures,
        connectionAttempts: slot.connectionAttempts,
        pinned: slot.pinned,
      };
    });

    return {
      hasClient,
      isConnecting,
      isDisconnecting: this.disconnecting,
      connectionAttempts: totalAttempts,
      healthCheckFailures: totalHealthFailures,
      lastConnectedAt: mostRecentConnect,
      lastOperationAt: mostRecentOp,
      ldapUrl: this.config.url,
      bindDN: this.config.bindDN,
      inFlightCount: totalInFlight,
      totalDeadlineMs: this.totalDeadlineDefault,
      keepAliveIntervalMs: this.keepAliveIntervalMs,
      poolSize: this.pool.length,
      perClient,
    };
  }
}

export { LdapConnectionManager };
