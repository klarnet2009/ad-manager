import { NextRequest, NextResponse } from 'next/server';
import { LdapConnectionManager } from '@/lib/ldap/connection-manager';
import { withLdap } from '@/lib/ldap/client';
import { getCurrentUser, unauthorizedResponse, forbiddenResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { Role } from '@/lib/types';

export const dynamic = 'force-dynamic';

// This endpoint discloses LDAP_URL, bind DN, hostname diagnostics, and
// RootDSE entries — strictly ops-debug surface that must not be reachable by
// unauthenticated callers or in production builds.
//
// Defense in depth:
//   1. In production, return 404 (no info that the endpoint exists at all —
//      safer than 403 which confirms the route is mounted).
//   2. In non-prod, require an authenticated admin session.
export const GET = withRequestContext(async (request: NextRequest) => {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 });
  }

  const user = await getCurrentUser(request);
  if (!user) {
    return unauthorizedResponse();
  }
  if (user.role !== Role.ADMIN) {
    console.warn(`[LDAP-DEBUG] User ${user.samAccountName} denied: admin role required`);
    return forbiddenResponse();
  }

  const start = Date.now();
  const manager = LdapConnectionManager.getInstance();
  const diag = manager.getDiagnosticInfo();

  let healthCheckResult: 'healthy' | 'unhealthy' | 'error';
  let healthCheckMs: number;
  let healthCheckError: string | null = null;
  let rootDse: Record<string, unknown> | null = null;

  try {
    const hcStart = Date.now();
    await withLdap(async (client) => {
      const { searchEntries } = await client.search('', {
        filter: '(objectClass=*)',
        scope: 'base',
        attributes: ['objectClass', 'namingContexts', 'defaultNamingContext', 'dnsHostName', 'forestFunctionality'],
        sizeLimit: 1,
        timeLimit: 10,
      });
      if (searchEntries.length > 0) {
        rootDse = Object.fromEntries(
          Object.entries(searchEntries[0]).filter(([k]) => k !== 'objectClass')
        );
      }
    }, { idempotent: true });
    healthCheckMs = Date.now() - hcStart;
    healthCheckResult = 'healthy';
  } catch (error) {
    healthCheckMs = Date.now() - start;
    healthCheckResult = 'unhealthy';
    healthCheckError = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }

  const totalMs = Date.now() - start;

  const configCheck = {
    NEXTAUTH_SECRET_SET: !!process.env.NEXTAUTH_SECRET,
    LDAP_URL: process.env.LDAP_URL || '(not set)',
    LDAP_REJECT_UNAUTHORIZED: process.env.LDAP_REJECT_UNAUTHORIZED || '(default)',
    LDAP_DEBUG: process.env.LDAP_DEBUG || '0',
    NODE_ENV: process.env.NODE_ENV || '(not set)',
    PORT: process.env.PORT || '3100',
  };

  // Include pool-level diagnostics so operators can see per-client
  // health and quickly diagnose whether the pool is sized appropriately.
  const healthyCount = diag.perClient.filter(c => c.hasClient && !c.isConnecting).length;
  const inUseCount = diag.perClient.filter(c => c.inFlightCount > 0 || c.pinned).length;

  return NextResponse.json({
    status: healthCheckResult === 'healthy' ? 'ok' : 'error',
    ldap: {
      url: diag.ldapUrl,
      bindDN: diag.bindDN,
      hasClient: diag.hasClient,
      isConnecting: diag.isConnecting,
      isDisconnecting: diag.isDisconnecting,
      connectionAttempts: diag.connectionAttempts,
      healthCheckFailures: diag.healthCheckFailures,
      lastConnectedAt: diag.lastConnectedAt,
      lastOperationAt: diag.lastOperationAt,
    },
    pool: {
      size: diag.poolSize,
      inUse: inUseCount,
      healthy: healthyCount,
      perClient: diag.perClient,
    },
    healthCheck: {
      result: healthCheckResult,
      latencyMs: healthCheckMs,
      error: healthCheckError,
    },
    rootDse,
    config: configCheck,
    timing: {
      totalMs,
      timestamp: new Date().toISOString(),
    },
    _hint: healthCheckResult === 'unhealthy'
      ? 'If totalMs is low (< 1s) but you see Gateway Timeout in browser, the timeout is likely from the reverse proxy (Traefik/NGINX), not from LDAP. Check proxy timeout settings.'
      : undefined,
  }, {
    status: healthCheckResult === 'healthy' ? 200 : 503,
  });
});
