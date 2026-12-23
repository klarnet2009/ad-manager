import { NextResponse } from 'next/server';

/**
 * GET /api/health
 *
 * Process-liveness probe. Returns 200 if the Node process is responsive; it
 * does NOT touch LDAP. The Docker healthcheck uses it, so that an AD outage
 * does not restart the container. For a probe that ALSO checks LDAP (a load
 * balancer readiness target, for example), add a separate /api/ready endpoint;
 * don't graft LDAP onto this one.
 */
export function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'ad-manager',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
}
