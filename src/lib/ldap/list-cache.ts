/**
 * Directory list cache.
 *
 * A full list is expensive: paged search of the whole subtree → parse → sort →
 * slice. Several at once (the dashboard alone needs 6) would saturate the event
 * loop with BER parsing, use much memory and run into the LDAP timeouts, and
 * each retry would add the same load again.
 *
 * This module gives the service layer:
 *   - a short-TTL in-memory cache for parsed list results, so repeated page
 *     views / stat queries within the window cost zero LDAP round-trips;
 *   - request coalescing: concurrent identical loads share ONE in-flight
 *     promise instead of issuing N parallel directory dumps;
 *   - version-based invalidation: `invalidateDirectoryCache()` bumps a global
 *     version, instantly discarding everything. It is called automatically
 *     from `withLdap()` after every non-idempotent (write) operation, so
 *     admins always see their own changes immediately.
 *
 * Staleness window for EXTERNAL changes (another admin via ADUC) is bounded
 * by the TTL — default 30s, tune via LDAP_LIST_CACHE_TTL_MS, set 0 to disable.
 */

const DEFAULT_TTL_MS = 30_000;

function getTtlMs(): number {
  const raw = process.env.LDAP_LIST_CACHE_TTL_MS;
  if (raw === undefined) return DEFAULT_TTL_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_TTL_MS;
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
  version: number;
}

interface InflightEntry {
  promise: Promise<unknown>;
  version: number;
}

let directoryVersion = 0;
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, InflightEntry>();

/** Drop everything cached. Called after every LDAP write. */
export function invalidateDirectoryCache(): void {
  directoryVersion++;
  cache.clear();
}

/** Current directory version — progressive-search keys its states to this. */
export function getDirectoryVersion(): number {
  return directoryVersion;
}

/** Sweep expired entries so abandoned keys don't accumulate forever. */
function sweepIfNeeded(): void {
  if (cache.size < 64) return;
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now || entry.version !== directoryVersion) {
      cache.delete(key);
    }
  }
}

/**
 * Return the cached value for `key` if fresh, otherwise run `loader` —
 * coalescing concurrent callers onto a single in-flight load.
 */
export async function getCachedList<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const ttl = getTtlMs();
  if (ttl === 0) return loader();

  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now && hit.version === directoryVersion) {
    return hit.value as T;
  }

  const fly = inflight.get(key);
  if (fly && fly.version === directoryVersion) {
    return fly.promise as Promise<T>;
  }

  const version = directoryVersion;
  const promise = loader()
    .then(value => {
      // Don't cache a result that raced with an invalidation — it may
      // predate the write that bumped the version.
      if (version === directoryVersion) {
        cache.set(key, { value, expiresAt: Date.now() + ttl, version });
        sweepIfNeeded();
      }
      return value;
    })
    .finally(() => {
      if (inflight.get(key)?.promise === promise) {
        inflight.delete(key);
      }
    });

  inflight.set(key, { promise, version });
  return promise;
}

/** Diagnostic snapshot for /api/ldap-debug. */
export function getListCacheInfo(): { size: number; inflight: number; version: number; ttlMs: number } {
  return { size: cache.size, inflight: inflight.size, version: directoryVersion, ttlMs: getTtlMs() };
}
