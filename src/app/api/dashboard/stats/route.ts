import { NextRequest, NextResponse } from 'next/server';
import { countUsers, countGroups, getAuditLogs } from '@/lib/services';
import { listOUs } from '@/lib/services/ou.service';
import { getCurrentUser, hasPermission, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { dnsDomainFromBaseDn } from '@/lib/utils/dn-helpers';

// Routine sign-ins would push every change out of a list of ten.
const ROUTINE_ACTIONS = new Set(['login', 'login_success', 'logout', 'session_invalid']);

function configuredDomain(): string | null {
  return dnsDomainFromBaseDn(
    process.env.LDAP_BASE_DN || process.env.LDAP_SEARCH_BASE || ''
  );
}

export const GET = withRequestContext(async (request: NextRequest) => {
  // Requires a session. Every role sees the same numbers, but audit entries
  // need canViewAuditLogs.
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();
  const mayViewAudit = hasPermission(user, 'canViewAuditLogs');

  try {
    // Counts use the "1.1" no-attributes search and a short-TTL cache, because
    // reading every entry just to count it is too slow and loads the shared LDAP
    // connection. listOUs is fenced so a structure-level error doesn't blank the
    // page: its count is then null.
    const [
      enabledUsersCount,
      disabledUsersCount,
      totalUsersCount,
      securityGroupsCount,
      distributionGroupsCount,
      totalGroupsCount,
      ous,
      auditResult,
      securityAlertsResult,
    ] = await Promise.all([
      countUsers({ enabled: true }),
      countUsers({ enabled: false }),
      countUsers(),
      countGroups({ groupType: 'security' }),
      countGroups({ groupType: 'distribution' }),
      countGroups(),
      listOUs().catch(() => null),
      mayViewAudit ? getAuditLogs({}, 1, 200) : null,
      mayViewAudit ? getAuditLogs({ severity: 'critical' }, 1, 5) : null,
    ]);

    // shortcut: looks at the newest 200 rows, filter in SQL if sign-ins ever fill them all.
    const recentActivity = (auditResult?.items ?? [])
      .filter((log) => !ROUTINE_ACTIONS.has(log.action))
      .slice(0, 10)
      .map(log => ({
      id: log.id,
      timestamp: log.timestamp,
      user: log.performedBy,
      action: log.action.replace(/_/g, ' '), // user_created -> user created
      resource: `${log.objectType} ${log.objectName}`,
      severity: log.severity,
      success: log.success,
    }));

    const securityAlerts = (securityAlertsResult?.items ?? []).map(log => ({
      id: log.id,
      timestamp: log.timestamp,
      action: log.action.replace(/_/g, ' '),
      target: log.objectName,
      details: log.details || 'Critical security event detected',
      ipAddress: log.ipAddress || 'Unknown IP',
    }));

    const stats = {
      domain: configuredDomain(),
      directoryReachable: true,
      totalUsers: totalUsersCount,
      enabledUsers: enabledUsersCount,
      disabledUsers: disabledUsersCount,
      totalGroups: totalGroupsCount,
      securityGroups: securityGroupsCount,
      distributionGroups: distributionGroupsCount,
      organizationalUnits: ous?.length ?? null,
      recentActivity,
      securityAlerts,
      securityAlertCount: securityAlertsResult?.total ?? null,
    };

    return NextResponse.json(stats);
  } catch (error) {
    console.error('Dashboard stats error:', error);
    return NextResponse.json(
      {
        error: getSafeErrorMessage(error, 'Dashboard stats'),
        domain: configuredDomain(),
        directoryReachable: false,
      },
      { status: 500 }
    );
  }
});
