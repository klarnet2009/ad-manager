import { NextRequest, NextResponse } from 'next/server';
import { auditActor, logAuditEvent, type AuditObjectType } from '@/lib/services/audit.service';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { auditExportBodySchema } from '@/lib/utils/input-validator';
import { withPermission } from '@/lib/utils/rbac';
import { getClientIP } from '@/lib/utils/request';
import { errorResponse, parseBody } from '../../_lib/directory-write';

const OBJECT_TYPES: Record<string, AuditObjectType> = {
  users: 'user', passwords: 'user', groups: 'group', members: 'group', computers: 'computer', audit: 'system',
};
const NAMES: Record<string, string> = {
  passwords: 'expiring passwords', audit: 'audit events',
};

/** Records that a list left the app as a file. The browser makes the file from answers it already has. */
export const POST = withRateLimit(withCSRFValidation(withPermission('canExport', async (request: NextRequest, user) => {
  try {
    const { list, count, filter, groupDn } = await parseBody(request, auditExportBodySchema);
    const name = groupDn ? `members of ${rdnValue(groupDn)}` : NAMES[list] ?? list;
    await logAuditEvent('export', OBJECT_TYPES[list], groupDn ? rdnValue(groupDn) : name, auditActor(user), {
      objectDn: groupDn,
      performedByDn: user.dn,
      ipAddress: getClientIP(request),
      details: `Exported ${count} ${name}${filter ? ` (${filter})` : ''}`,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Record export');
  }
})), 'mutation');
