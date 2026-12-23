import { NextRequest, NextResponse } from 'next/server';
import { deleteGroup } from '@/lib/services';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { bulkGroupsBodySchema } from '@/lib/utils/input-validator';
import type { ErrorCode } from '@/lib/types';
import { validateConfirmation } from '@/lib/utils/confirmation';
import { rdnValue } from '@/lib/utils/dn-helpers';
import {
  assertBulkAllowed,
  assertMayModify,
  audited,
  confirmDelete,
  errorCode,
  errorResponse,
  errorText,
  parseBody,
  resolveTarget,
} from '../../_lib/directory-write';

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }

  try {
    // Delete is the only bulk operation for groups.
    const body = await parseBody(request, bulkGroupsBodySchema);
    const { groups } = body;
    if (!hasPermission(currentUser, 'canDeleteGroups')) {
      return forbiddenResponse('You do not have permission to delete groups');
    }
    assertBulkAllowed(currentUser, groups.length);
    validateConfirmation(body);

    const results: { group: string; success: boolean; error?: string; code?: ErrorCode }[] = [];
    for (const groupDn of groups) {
      try {
        // Checks run inside the audited write, so a refused item is recorded too.
        await audited(
          request,
          currentUser,
          {
            action: 'group_deleted',
            objectType: 'group',
            objectName: rdnValue(groupDn),
            objectDn: groupDn,
            details: 'Deleted group',
            reason: body.reason,
          },
          async () => {
            const target = await resolveTarget('group', groupDn);
            await assertMayModify(currentUser, target.dn);
            await confirmDelete(body, target, '', groups.length);
            await deleteGroup(target.dn);
          }
        );
        results.push({ group: groupDn, success: true });
      } catch (error) {
        results.push({ group: groupDn, success: false, error: errorText(error, 'Bulk group op'), code: errorCode(error) });
      }
    }

    const success = results.filter((result) => result.success).length;
    return NextResponse.json({
      results,
      summary: { total: groups.length, success, failed: groups.length - success },
    });
  } catch (error) {
    return errorResponse(error, 'Bulk operation');
  }
}), 'mutation');
