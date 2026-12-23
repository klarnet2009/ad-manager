import { NextRequest, NextResponse } from 'next/server';
import { moveUser } from '@/lib/services';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { parentDn } from '@/lib/utils/dn-helpers';
import { moveBodySchema } from '@/lib/utils/input-validator';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import {
  assertIsContainer,
  assertMayModify,
  assertMayMoveTo,
  audited,
  errorResponse,
  movedDn,
  parseBody,
  resolveTarget,
} from '../../../_lib/directory-write';

export const POST = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canEditUsers')) {
    return forbiddenResponse('You do not have permission to move users');
  }

  try {
    const { newParentDn } = await parseBody(request, moveBodySchema);
    const target = await resolveTarget('user', (await context.params).id);
    const newDn = await audited(
      request,
      currentUser,
      {
        action: 'object_moved',
        objectType: 'user',
        objectName: target.name,
        objectDn: target.dn,
        relatedDn: movedDn(target.dn, newParentDn),
        details: `Moved user to ${newParentDn}`,
        changes: { parent: { old: parentDn(target.dn), new: newParentDn } },
      },
      async () => {
        assertMayMoveTo(currentUser, newParentDn);
        await assertMayModify(currentUser, target.dn);
        await assertIsContainer(newParentDn);
        return moveUser(target.dn, newParentDn);
      }
    );
    return NextResponse.json({ success: true, newDn });
  } catch (error) {
    return errorResponse(error, 'Move user');
  }
}), 'mutation');
