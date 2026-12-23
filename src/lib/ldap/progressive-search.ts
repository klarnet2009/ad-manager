/**
 * Progressive (incremental) directory search.
 *
 * This module serves sorted pages without reading the whole subtree, by
 * fetching only as many LDAP pages as the caller actually needs:
 *
 *   - AD sorts server-side via ServerSideSortingRequestControl
 *     (1.2.840.113556.1.4.473, marked critical) — so the first N entries of
 *     the paged stream ARE the globally sorted prefix, no full scan needed.
 *   - `client.searchPaginated()` is an AsyncGenerator; we pull 200-entry LDAP
 *     pages until the accumulated prefix covers the requested UI page, then
 *     stop. Scrolling further resumes the SAME paused stream (RFC 2696
 *     cookie), so each infinite-scroll step costs one LDAP page, not a dump.
 *   - Accumulators are keyed by (base, filter, sort) and reused across
 *     requests; they expire after STATE_TTL_MS idle, are dropped whenever a
 *     directory write bumps the list-cache version, and the store is
 *     LRU-capped.
 *
 * If AD refuses the sort control (non-indexed attribute over a huge subtree,
 * non-AD server) the caller catches and falls back to the cached full
 * dump — correctness is never sacrificed, only the optimization.
 */

import { ServerSideSortingRequestControl } from 'ldapts';
import type { SearchResult } from 'ldapts';
import { LdapConnectionManager, type PinnedHandle } from './connection-manager';
import { LDAPSearchLimits } from '../config/ldap.config';
import { classifyLdapError } from './errors';
import { getDirectoryVersion } from './list-cache';
import { getPerformedBy } from '../utils/request-context';

const LDAP_PAGE_SIZE = 200;
// Short on purpose: someone who scrolls sends the next request inside this
// window, and an abandoned cursor soon frees its pinned pool slot.
const STATE_TTL_MS = 30_000;
const MAX_STATES = 32;
// Per-session cap on unique (base,filter,sort) keys, so that one user cannot
// fill the whole state table.
const MAX_STATES_PER_SESSION = 4;
const PULL_TIMEOUT_MS = 15_000;

export interface ProgressiveSearchOptions<T> {
  searchBase: string;
  filter: string;
  attributes: string[];
  /** Raw LDAP attribute to sort by (server-side). */
  sortAttribute: string;
  sortDescending: boolean;
  parse: (entry: any) => T;
  /** Leaves out what the filter cannot express. It must depend on nothing that is not in the key. */
  keep?: (item: T) => boolean;
  /** Reads again what was read longer ago than this. For the first page of a list that must be true now. */
  maxAgeMs?: number;
}

export interface ProgressiveSearchResult<T> {
  /** Sorted prefix of the result set; complete when `done`. */
  items: T[];
  /** True when no more entries will follow: the search is exhausted or the limit is reached. */
  done: boolean;
  /** True when the limit was reached, so the directory can hold more. */
  limited?: boolean;
}

interface State {
  entries: unknown[];
  done: boolean;
  limited: boolean;
  gen: AsyncGenerator<SearchResult> | null;
  /** Set by closeState. Its stream is gone, so a request that still needs entries starts over. */
  closed: boolean;
  /**
   * Pinned pool slot for the lifetime of this paged stream. The
   * RFC 2696 cookie is tied to the underlying TCP socket, so all subsequent
   * pulls MUST go to the same client. Released when the stream ends.
   */
  pinned: PinnedHandle | null;
  /** Serialization chain: concurrent requests for one key pull in order. */
  pump: Promise<unknown>;
  version: number;
  openedAt: number;
  lastAccess: number;
  /** Who pinned this state (for per-session cap accounting). */
  sessionKey: string;
}

const states = new Map<string, State>();

/**
 * Pinned-slot cap. We never pin more than `poolSize - 1`
 * slots — there is always at least one round-robin slot free for short
 * synchronous reads (login, RBAC checks, dashboard counts). Cached after
 * first read because the pool size is set at manager-construction time and
 * doesn't change at runtime.
 */
let cachedPinnedCap: number | null = null;
function pinnedCap(): number {
  if (cachedPinnedCap !== null) return cachedPinnedCap;
  try {
    const stats = LdapConnectionManager.getInstance().getDiagnosticInfo();
    cachedPinnedCap = Math.max(1, stats.poolSize - 1);
  } catch {
    // Manager not yet initialised — be conservative.
    cachedPinnedCap = 1;
  }
  return cachedPinnedCap;
}

function countActivePinned(): number {
  let n = 0;
  for (const state of states.values()) {
    if (state.pinned) n++;
  }
  return n;
}

function countPerSession(sessionKey: string): number {
  let n = 0;
  for (const state of states.values()) {
    if (state.sessionKey === sessionKey) n++;
  }
  return n;
}

/** End the paged stream and give its connection back. The entries stay usable. */
function endStream(state: State, discardClient = false): void {
  const gen = state.gen;
  state.gen = null;
  if (gen) {
    // Fire-and-forget: lets ldapts settle the abandoned paged stream.
    void Promise.resolve(gen.return(undefined as never)).catch(() => {});
  }
  // Release the pinned pool slot so it returns to round-robin.
  if (state.pinned) {
    try { state.pinned.release(discardClient); } catch { /* ignore */ }
    state.pinned = null;
  }
}

function closeState(state: State, discardClient = false): void {
  state.closed = true;
  endStream(state, discardClient);
}

function evict(): void {
  const now = Date.now();
  const version = getDirectoryVersion();
  for (const [key, state] of states) {
    if (state.version !== version || now - state.lastAccess > STATE_TTL_MS) {
      closeState(state);
      states.delete(key);
    }
  }
  while (states.size > MAX_STATES) {
    let oldestKey: string | null = null;
    let oldestAccess = Infinity;
    for (const [key, state] of states) {
      if (state.lastAccess < oldestAccess) {
        oldestAccess = state.lastAccess;
        oldestKey = key;
      }
    }
    if (!oldestKey) break;
    closeState(states.get(oldestKey)!);
    states.delete(oldestKey);
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Progressive LDAP pull timed out after ${ms}ms`)), ms).unref?.(),
    ),
  ]);
}

/** Another request can close a state while this one waits for the directory. */
function assertOpen(state: State): void {
  if (state.closed) throw new Error('Progressive search was closed while it was in use');
}

async function openGenerator<T>(state: State, opts: ProgressiveSearchOptions<T>): Promise<AsyncGenerator<SearchResult>> {
  // Paged streams must live on a single pool slot for the lifetime
  // of the RFC 2696 cookie. Acquire a pinned handle once per state and reuse
  // it for every subsequent pull.
  const manager = LdapConnectionManager.getInstance();
  if (!state.pinned) {
    // Refuse to pin if doing so would consume the last free
    // round-robin slot. The caller catches and falls back to the cached
    // full-dump path, so correctness is preserved.
    if (countActivePinned() >= pinnedCap()) {
      throw new Error('Pinned-slot cap reached — falling back to non-progressive search');
    }
    const pinned = await manager.acquirePinned();
    if (state.closed) pinned.release();
    assertOpen(state);
    state.pinned = pinned;
  }
  const sortControl = new ServerSideSortingRequestControl({
    critical: true,
    value: {
      attributeType: opts.sortAttribute,
      orderingRule: '',
      reverseOrder: opts.sortDescending,
    },
  });
  return state.pinned.client.searchPaginated(
    opts.searchBase,
    {
      filter: opts.filter,
      scope: 'sub',
      attributes: opts.attributes,
      paged: { pageSize: LDAP_PAGE_SIZE },
    },
    sortControl,
  );
}

async function pullUntil<T>(state: State, needed: number, opts: ProgressiveSearchOptions<T>): Promise<void> {
  // A short page is the last one, but only the next pull says so. Without it the
  // caller would report an exact total as an estimate.
  let lastPageWasShort = false;
  const limit = LDAPSearchLimits.maxResults;
  while (!state.done && state.entries.length < limit && (state.entries.length < needed || lastPageWasShort)) {
    assertOpen(state);
    if (!state.gen) {
      state.gen = await openGenerator(state, opts);
      assertOpen(state);
    }
    const next = await withTimeout(state.gen.next(), PULL_TIMEOUT_MS);
    assertOpen(state);
    if (next.done) {
      state.done = true;
      break;
    }
    for (const entry of next.value.searchEntries) {
      const item = opts.parse(entry);
      if (!opts.keep || opts.keep(item)) state.entries.push(item);
    }
    lastPageWasShort = next.value.searchEntries.length < LDAP_PAGE_SIZE;
    // An empty final page can come back with done=false; the next pull
    // returns done=true and the loop exits naturally.
  }
  // A list ends at the limit, so that no request keeps a whole large directory in memory.
  if (state.entries.length >= limit) {
    state.entries.length = limit;
    state.limited = !state.done;
    state.done = true;
  }
  if (state.done) endStream(state);
}

/**
 * Return at least `neededCount` sorted entries for the given search (or all of
 * them, if the result set is smaller), up to LDAPSearchLimits.maxResults.
 * Retries once with a fresh state on transient failure (dead paged cookie after
 * a reconnect, or a state that was closed meanwhile); rethrows otherwise so the
 * caller can fall back to the full-dump path.
 */
export async function fetchProgressive<T>(
  key: string,
  neededCount: number,
  opts: ProgressiveSearchOptions<T>,
  isRetry = false,
): Promise<ProgressiveSearchResult<T>> {
  evict();

  // Per-session cap. We track the requesting user via the
  // request-context displayName when available; anonymous / system contexts
  // collapse to the global '__shared__' bucket. Existing states for this key
  // are exempt (we're resuming, not creating).
  const sessionKey = getPerformedBy() ?? '__shared__';

  let state = states.get(key);
  if (state && opts.maxAgeMs !== undefined && Date.now() - state.openedAt > opts.maxAgeMs) {
    closeState(state);
    states.delete(key);
    state = undefined;
  }
  if (!state) {
    if (countPerSession(sessionKey) >= MAX_STATES_PER_SESSION) {
      throw new Error(
        `Per-session progressive-search cap reached (${MAX_STATES_PER_SESSION}) — falling back to non-progressive search`,
      );
    }
    state = {
      entries: [],
      done: false,
      limited: false,
      gen: null,
      closed: false,
      pinned: null,
      pump: Promise.resolve(),
      version: getDirectoryVersion(),
      openedAt: Date.now(),
      lastAccess: Date.now(),
      sessionKey,
    };
    states.set(key, state);
  }
  state.lastAccess = Date.now();

  const run = state.pump.then(() => pullUntil(state, neededCount, opts));
  // Keep the chain alive regardless of this pull's outcome.
  state.pump = run.catch(() => {});

  try {
    await run;
  } catch (err) {
    // ldapts reconnects a broken paged stream without a bind, so do not reuse that client.
    closeState(state, classifyLdapError(err) !== 'data');
    // Another request may have put a new state under this key already.
    if (states.get(key) === state) states.delete(key);
    if (!isRetry) {
      return fetchProgressive(key, neededCount, opts, true);
    }
    throw err;
  }

  state.lastAccess = Date.now();
  return { items: state.entries as T[], done: state.done, limited: state.limited };
}
