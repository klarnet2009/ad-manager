import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { renameOU } from '@/lib/services';
import { escapeDNValue } from '@/lib/ldap/queries';
import { parentDn } from '@/lib/utils/dn-helpers';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { audited, errorResponse, parseBody, resolveTarget, type WriteEvent } from '../../../_lib/directory-write';

// Body schema for OU rename
const renameOUBodySchema = z.object({
  newName: z.string().trim().min(1, 'newName is required').max(64, 'newName too long'),
}).strict();

export const POST = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canManageOUs')) {
    return forbiddenResponse('You do not have permission to manage organizational units');
  }

  try {
    const { newName } = await parseBody(request, renameOUBodySchema);
    const target = await resolveTarget('ou', (await context.params).id);
    // The AuditAction type does not have an 'ou_renamed' member.
    const event: WriteEvent = {
      action: 'ou_modified',
      objectType: 'ou',
      objectName: target.name,
      objectDn: target.dn,
      relatedDn: `OU=${escapeDNValue(newName)},${parentDn(target.dn)}`,
      details: `Renamed OU to ${newName}`,
      changes: { name: { old: target.name, new: newName } },
    };
    const newDn = await audited(request, currentUser, event, async () => {
      // The log gets the DN as the directory writes it, like every later event of this OU.
      event.relatedDn = await renameOU(target.dn, newName);
      return event.relatedDn;
    });
    return NextResponse.json({ success: true, newDn });
  } catch (error) {
    return errorResponse(error, 'OU operation');
  }
}), 'mutation');
