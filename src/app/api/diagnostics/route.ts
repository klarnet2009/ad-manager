import { NextRequest, NextResponse } from 'next/server';
import { DiagnosticsConfig } from '@/lib/config';
import { LdapConnectionManager } from '@/lib/ldap/connection-manager';
import { getLdapDiagnosticsSnapshot } from '@/lib/ldap/diagnostics';
import { getRecentSlowOperations, getSlowOperationCounts } from '@/lib/db/diagnostics';
import { getCurrentUser, unauthorizedResponse, forbiddenResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { Role } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Admin-facing view of slow and timed-out directory operations, behind the
 * Settings → Diagnostics tab. Unlike /api/ldap-debug (404 in production,
 * because it echoes LDAP_URL / bindDN / RootDSE), this endpoint carries none
 * of that, only call counts, durations and error *names*. It therefore stays
 * reachable in production, where such problems have to be diagnosed. The
 * admin-role check alone is the gate.
 */
export const GET = withRequestContext(async (request: NextRequest) => {
  const user = await getCurrentUser(request);
  if (!user) {
    return unauthorizedResponse();
  }
  if (user.role !== Role.ADMIN) {
    return forbiddenResponse();
  }

  const sinceBoot = getLdapDiagnosticsSnapshot();

  const diag = LdapConnectionManager.getInstance().getDiagnosticInfo();
  const healthyCount = diag.perClient.filter(c => c.hasClient && !c.isConnecting).length;
  const inUseCount = diag.perClient.filter(c => c.inFlightCount > 0 || c.pinned).length;

  let counts: { last1h: unknown; last24h: unknown; last7d: unknown };
  let recentSlowOperations: ReturnType<typeof getRecentSlowOperations> = [];
  try {
    counts = {
      last1h: getSlowOperationCounts(60 * 60 * 1000),
      last24h: getSlowOperationCounts(24 * 60 * 60 * 1000),
      last7d: getSlowOperationCounts(7 * 24 * 60 * 60 * 1000),
    };
    recentSlowOperations = getRecentSlowOperations(50);
  } catch (err) {
    console.error('[DIAGNOSTICS] Failed to read persisted slow-operation log:', err);
    counts = { last1h: null, last24h: null, last7d: null };
  }

  return NextResponse.json({
    sinceBoot,
    pool: {
      size: diag.poolSize,
      inUse: inUseCount,
      healthy: healthyCount,
    },
    persisted: {
      counts,
      recentSlowOperations,
      retentionDays: DiagnosticsConfig.retentionDays,
    },
  });
});
