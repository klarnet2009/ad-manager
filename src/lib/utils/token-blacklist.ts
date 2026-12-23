/**
 * JWT Token Revocation
 *
 * Revoked token ids (jti) are persisted to SQLite (`revoked_tokens`), so
 * revocation survives container restarts. Every JWT the app issues carries a
 * jti. A periodic cleanup prunes expired entries.
 */

import {
    revokeJti,
    isJtiRevoked,
    pruneExpiredRevokedJtis,
    getRevokedJtiCount,
} from '../db/sqlite';

// Cleanup interval (every 5 minutes)
const CLEANUP_INTERVAL = 5 * 60 * 1000;

/**
 * Add a JTI to the persistent blacklist. Survives restarts.
 */
export function blacklistTokenByJti(jti: string, expiresAt?: Date): void {
    const expiry = expiresAt?.getTime() || Date.now() + 3600000;
    try {
        revokeJti(jti, expiry);
        console.log(`[AUTH] JTI revoked: ${jti}. Total: ${getRevokedJtiCount()}`);
    } catch (err) {
        // If SQLite is unavailable we degrade rather than reject the logout.
        console.error('[AUTH] Failed to persist JTI revocation; logout still completes:', err);
    }
}

/**
 * Check if a JTI is blacklisted. Reads from the persistent store.
 */
export function isJtiBlacklisted(jti: string): boolean {
    try {
        return isJtiRevoked(jti);
    } catch (err) {
        console.error('[AUTH] Failed to query JTI revocation; failing closed (treating as revoked):', err);
        // Fail closed — if we can't verify, treat as revoked. Safer than
        // accepting a possibly-revoked token.
        return true;
    }
}

/**
 * Clean up expired entries from the persistent JTI store.
 */
export function cleanupBlacklist(): void {
    try {
        const prunedJtis = pruneExpiredRevokedJtis();
        if (prunedJtis > 0) {
            console.log(`[AUTH] Pruned ${prunedJtis} expired JTIs`);
        }
    } catch (err) {
        console.error('[AUTH] Failed to prune expired JTIs:', err);
    }
}

/**
 * Get blacklist stats (for debugging)
 */
export function getBlacklistStats(): { size: number; oldestExpiry: number | null } {
    let jtiCount = 0;
    try { jtiCount = getRevokedJtiCount(); } catch { /* tolerate */ }
    // `oldestExpiry` is not tracked in this process (SQLite holds the expiry per
    // row). It is null to keep the response shape for callers that destructure it.
    return { size: jtiCount, oldestExpiry: null };
}

// Start periodic cleanup
if (typeof setInterval !== 'undefined') {
    const cleanupTimer = setInterval(cleanupBlacklist, CLEANUP_INTERVAL);
    cleanupTimer.unref?.();
}
