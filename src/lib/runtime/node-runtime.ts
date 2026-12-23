/**
 * Node-only server bootstrap.
 *
 * Everything here touches Node built-ins (`process.on`, `setInterval`, the
 * SQLite handle, the LDAP socket) and must NEVER be evaluated in the Edge
 * runtime. `src/instrumentation.ts` reaches this module through a dynamic
 * `import()` gated behind `NEXT_RUNTIME === 'nodejs'`, so the Edge bundle
 * never statically includes it — which is also what silences the
 * "A Node.js API is used (process.on) which is not supported in the Edge
 * Runtime" build warning that fires when these calls sit directly in
 * instrumentation.ts.
 */

import { subscribe } from 'node:diagnostics_channel';
import type { IncomingMessage } from 'node:http';
import { peerAddressHeader } from '../utils/ip-allowlist';

let registered = false;

export async function registerNodeRuntime(): Promise<void> {
  // Guard against double-registration (HMR re-imports, repeated register()).
  if (registered) return;
  registered = true;

  recordPeerAddresses();

  // Before any module that reads its settings from process.env at load time.
  const { applyStoredConfig, ensureAuthSecret } = await import('../utils/env-writer');
  applyStoredConfig();
  ensureAuthSecret();

  // Fail fast on insecure env configuration. runEnvValidation() throws.
  const { runEnvValidation } = await import('../config/env-validator');
  try {
    runEnvValidation();
  } catch (error) {
    // Next keeps the process alive after a failed hook and answers 500 to everything,
    // so the container would look started. The validator has already printed the reason.
    if (process.env.NODE_ENV === 'production') process.exit(1);
    throw error;
  }

  // Opening the database also updates its schema, and refuses one from a newer version.
  try {
    await import('../db/sqlite');
  } catch (error) {
    console.error('[sqlite]', error instanceof Error ? error.message : error);
    if (process.env.NODE_ENV === 'production') process.exit(1);
    throw error;
  }

  const { announceSetupToken } = await import('../utils/setup-token');
  announceSetupToken();

  installCrashGuards();
  scheduleRetention();
  installShutdownHandlers();
}

/**
 * Give route handlers the address of the TCP peer. Next only exposes it by
 * filling an absent X-Forwarded-For, which a client can send itself.
 */
function recordPeerAddresses(): void {
  subscribe('http.server.request.start', (message) => {
    const { headers, socket } = (message as { request: IncomingMessage }).request;
    if (socket.remoteAddress) headers[peerAddressHeader()] = socket.remoteAddress;
  });
}

/**
 * Last-resort crash guards. Node 22 kills the process on any unhandled
 * rejection / uncaught exception by default; for this app a process death
 * means the reverse proxy serves 502 Bad Gateway to every user until the
 * container restarts. A stray rejection from a background timer or an orphaned
 * LDAP operation must not take down the whole admin tool — log it loudly
 * (greppable [FATAL-GUARD] tag) and keep serving. Availability is deliberately
 * chosen over crash-fast purity here: the LDAP connection manager already
 * self-heals its own state.
 */
function installCrashGuards(): void {
  if (process.listenerCount('unhandledRejection') === 0) {
    process.on('unhandledRejection', (reason) => {
      console.error('[FATAL-GUARD] Unhandled promise rejection (process kept alive):', reason);
    });
  }
  if (process.listenerCount('uncaughtException') === 0) {
    process.on('uncaughtException', (err) => {
      console.error('[FATAL-GUARD] Uncaught exception (process kept alive):', err);
    });
  }
}

/**
 * Daily prune of the SQLite-backed stores
 * that would otherwise grow unbounded — the audit log (bounded by
 * AuditLogConfig.retentionDays) and the rate-limit tables (expired lockout
 * rows + stale fixed-window counters). Both timers are `.unref()`'d so they
 * never block graceful shutdown.
 */
function scheduleRetention(): void {
  const runPrune = async () => {
    try {
      const { clearOldAuditLogs } = await import('../services/audit.service');
      const { AuditLogConfig } = await import('../config/app.config');
      const n = await clearOldAuditLogs(AuditLogConfig.retentionDays);
      if (n > 0) {
        console.log(`[AUDIT] retention prune removed ${n} rows older than ${AuditLogConfig.retentionDays} days`);
      }
    } catch (err) {
      console.error('[AUDIT] retention prune failed:', err);
    }

    try {
      const { pruneExpiredRateLimits } = await import('../db/rate-limit');
      const n = pruneExpiredRateLimits();
      if (n > 0) {
        console.log(`[RATE-LIMIT] prune removed ${n} stale rows`);
      }
    } catch (err) {
      console.error('[RATE-LIMIT] prune failed:', err);
    }

    try {
      const { pruneOldSlowOperations } = await import('../db/diagnostics');
      const { DiagnosticsConfig } = await import('../config/app.config');
      const n = pruneOldSlowOperations(DiagnosticsConfig.retentionDays);
      if (n > 0) {
        console.log(`[DIAGNOSTICS] retention prune removed ${n} rows older than ${DiagnosticsConfig.retentionDays} days`);
      }
    } catch (err) {
      console.error('[DIAGNOSTICS] retention prune failed:', err);
    }
  };

  // Kick off shortly after boot (so a long-running container with no restarts
  // still cycles through retention) and then once a day.
  const initial = setTimeout(runPrune, 60_000);
  initial.unref?.();
  const daily = setInterval(runPrune, 24 * 60 * 60 * 1000);
  daily.unref?.();
}

/**
 * The container platform and `docker stop` send SIGTERM. Without an
 * explicit handler Node exits immediately, killing in-flight paged LDAP
 * searches mid-roundtrip; the AD server then holds the paged-result cookie
 * until its idle timeout. Disconnect the LDAP service account and close
 * SQLite cleanly so WAL is checkpointed and the file lock released.
 */
function installShutdownHandlers(): void {
  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SHUTDOWN] ${signal} received, draining...`);

    const settled = (async () => {
      try {
        const { disconnectServiceAccount } = await import('../ldap');
        await disconnectServiceAccount();
      } catch (err) {
        console.error('[SHUTDOWN] disconnectServiceAccount failed:', err);
      }
      try {
        const { closeAuditDb } = await import('../services/audit.service');
        closeAuditDb();
      } catch (err) {
        console.error('[SHUTDOWN] closeAuditDb failed:', err);
      }
    })();

    // Give graceful drain up to 10s. Whichever resolves first wins.
    const timeout = new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        console.warn('[SHUTDOWN] drain timed out after 10s, exiting anyway');
        resolve();
      }, 10_000);
      t.unref?.();
    });

    Promise.race([settled, timeout]).finally(() => {
      console.log('[SHUTDOWN] exit');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
