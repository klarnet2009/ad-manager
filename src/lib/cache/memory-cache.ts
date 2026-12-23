/**
 * In-Memory Cache Implementation
 * Provides caching for frequently accessed data
 */

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
  createdAt: number;
}

interface CacheConfig {
  defaultTTL: number; // Time to live in milliseconds
  maxSize: number;    // Maximum number of entries
  checkInterval: number; // Interval to clean expired entries
}

const DEFAULT_CONFIG: CacheConfig = {
  defaultTTL: 5 * 60 * 1000, // 5 minutes
  maxSize: 1000,
  checkInterval: 60 * 1000, // 1 minute
};

class MemoryCache {
  private cache: Map<string, CacheEntry<any>> = new Map();
  private config: CacheConfig;
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(config: Partial<CacheConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.startCleanupTimer();
  }

  /**
   * Get a value from cache
   */
  get<T>(key: string): T | null {
    const entry = this.cache.get(key);
    
    if (!entry) {
      return null;
    }

    // Check if expired
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }

    return entry.data as T;
  }

  /**
   * Set a value in cache
   */
  set<T>(key: string, data: T, ttl?: number): void {
    // Enforce max size by removing oldest entries
    if (this.cache.size >= this.config.maxSize) {
      this.evictOldest();
    }

    const expiresAt = Date.now() + (ttl || this.config.defaultTTL);
    
    this.cache.set(key, {
      data,
      expiresAt,
      createdAt: Date.now(),
    });
  }

  /**
   * Check if key exists and is not expired
   */
  has(key: string): boolean {
    const entry = this.cache.get(key);
    
    if (!entry) {
      return false;
    }

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return false;
    }

    return true;
  }

  /**
   * Delete a specific key
   */
  delete(key: string): boolean {
    return this.cache.delete(key);
  }

  /**
   * Delete all keys matching a pattern
   */
  deletePattern(pattern: RegExp): number {
    let count = 0;
    
    for (const key of this.cache.keys()) {
      if (pattern.test(key)) {
        this.cache.delete(key);
        count++;
      }
    }

    return count;
  }

  /**
   * Clear all cache entries
   */
  clear(): void {
    this.cache.clear();
  }

  /**
   * Get cache statistics
   */
  getStats(): { size: number; maxSize: number } {
    return {
      size: this.cache.size,
      maxSize: this.config.maxSize,
    };
  }

  /**
   * Evict oldest entries when cache is full
   */
  private evictOldest(): void {
    const entriesToRemove = Math.ceil(this.config.maxSize * 0.1); // Remove 10%
    const sortedEntries = Array.from(this.cache.entries())
      .sort((a, b) => a[1].createdAt - b[1].createdAt);

    for (let i = 0; i < entriesToRemove && i < sortedEntries.length; i++) {
      this.cache.delete(sortedEntries[i][0]);
    }
  }

  /**
   * Clean up expired entries
   */
  private cleanup(): void {
    const now = Date.now();
    
    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expiresAt) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Start cleanup timer
   */
  private startCleanupTimer(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }

    this.cleanupTimer = setInterval(() => {
      this.cleanup();
    }, this.config.checkInterval);

    // Don't prevent process exit
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  /**
   * Stop cleanup timer (for graceful shutdown)
   */
  destroy(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.cache.clear();
  }
}

// Singleton instances for different cache types
export const ldapCache = new MemoryCache({
  defaultTTL: 2 * 60 * 1000, // 2 minutes for LDAP queries
  maxSize: 500,
});

export const ouCache = new MemoryCache({
  defaultTTL: 10 * 60 * 1000, // 10 minutes for OU list
  maxSize: 100,
});

export const domainCache = new MemoryCache({
  defaultTTL: 30 * 60 * 1000, // 30 minutes for domain suffixes
  maxSize: 50,
});

export const userCache = new MemoryCache({
  defaultTTL: 1 * 60 * 1000, // 1 minute for user data
  maxSize: 200,
});

export const groupCache = new MemoryCache({
  defaultTTL: 1 * 60 * 1000, // 1 minute for group data
  maxSize: 200,
});

/**
 * Generate cache key for LDAP queries
 */
export function generateLDAPCacheKey(
  base: string,
  filter: string,
  attributes?: string[]
): string {
  const attrKey = attributes ? attributes.sort().join(',') : '*';
  return `ldap:${base}:${filter}:${attrKey}`;
}

/**
 * Cache invalidation helpers
 */
export function invalidateUserCache(): void {
  userCache.clear();
  ldapCache.deletePattern(/^ldap:.*user/i);
}

export function invalidateGroupCache(): void {
  groupCache.clear();
  ldapCache.deletePattern(/^ldap:.*group/i);
}

export function invalidateAllCaches(): void {
  ldapCache.clear();
  userCache.clear();
  groupCache.clear();
  // Don't clear OU and domain caches as they change less frequently
}

export default MemoryCache;
