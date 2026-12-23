import { NextRequest, NextResponse } from 'next/server';
import { getAuditLogById } from '@/lib/services/audit.service';
import { withPermission } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';

/** One event of the app's own log. Rows that come from the directory exist only in the list. */
export const GET = withRequestContext(withPermission('canViewAuditLogs', async (
  _request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> }
) => {
  const entry = await getAuditLogById((await context.params).id);
  return entry
    ? NextResponse.json(entry)
    : NextResponse.json({ error: 'This event is not in the audit log, or it is older than the log keeps' }, { status: 404 });
}));
