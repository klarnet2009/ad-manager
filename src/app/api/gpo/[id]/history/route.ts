/**
 * GPO Change History
 *
 * GET /api/gpo/[id]/history — returns the change history for a single Group
 * Policy Object, sourced from this application's audit log.
 *
 * IMPORTANT: this feed only reflects GPO mutations performed THROUGH AD Manager
 * (create / modify / delete, and link / unlink / enable / disable / enforce /
 * unenforce). Changes made via GPMC, PowerShell, or any other tooling never
 * pass through this app and are NOT captured here. It is an honest, useful
 * subset of a policy's real change history — the UI should frame it as
 * "changes made in AD Manager", not a complete GPO audit trail.
 *
 * Auth: the feed is audit data, so it needs canViewAuditLogs like the audit page.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getGPOById } from '@/lib/services';
import { getAuditLogs } from '@/lib/services/audit.service';
import { isSameDn } from '@/lib/utils/dn-scope';
import { withPermission } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { decodeId } from '../../../_lib/directory-write';

export const dynamic = 'force-dynamic';

export const GET = withRequestContext(withPermission('canViewAuditLogs', async (
  _request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> }
) => {
  const params = await context.params;

  // Resolve the GPO first. getGPOById throws for a missing policy (and
  // formatLDAPError scrubs the message), so treat any resolution failure as
  // not-found and return a generic 404.
  let gpo;
  try {
    gpo = await getGPOById(decodeId(params.id));
  } catch {
    return NextResponse.json({ success: false, error: 'Group policy not found' }, { status: 404 });
  }

  try {
    // Pull app-recorded GPO audit rows. `objectType` (singular) is the field
    // getAuditLogs actually filters on.
    const { items } = await getAuditLogs({ objectType: 'gpo' }, 1, 200);

    const gpoName = gpo.displayName || gpo.cn;

    // Display names are not unique, so a row that has a DN is matched only by it.
    // Rows without one hold the policy GUID (failed changes) or only the name.
    const history = items
      .filter((entry) =>
        entry.objectDn
          ? isSameDn(entry.objectDn, gpo.dn)
          : entry.objectName === gpo.id || entry.objectName === gpoName
      )
      .sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );

    return NextResponse.json({ success: true, data: history });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: getSafeErrorMessage(error, 'GPO history') },
      { status: 500 }
    );
  }
}));
