import { NextRequest, NextResponse } from 'next/server';
import { moveComputer } from '@/lib/services/computer.service';
import { moveBodySchema } from '@/lib/utils/input-validator';
import { parentDn } from '@/lib/utils/dn-helpers';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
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
  // Uses the dedicated canManageComputers (admin + operator).
  if (!hasPermission(currentUser, 'canManageComputers')) {
    return forbiddenResponse('You do not have permission to move computers');
  }

  try {
    const { newParentDn } = await parseBody(request, moveBodySchema);
    const target = await resolveTarget('computer', (await context.params).id);
    const newDn = await audited(
      request,
      currentUser,
      {
        action: 'computer_modified',
        objectType: 'computer',
        objectName: target.name,
        objectDn: target.dn,
        relatedDn: movedDn(target.dn, newParentDn),
        details: `Moved computer to ${newParentDn}`,
        changes: { parent: { old: parentDn(target.dn), new: newParentDn } },
      },
      async () => {
        assertMayMoveTo(currentUser, newParentDn);
        await assertMayModify(currentUser, target.dn);
        await assertIsContainer(newParentDn);
        return moveComputer(target.dn, newParentDn);
      }
    );
    return NextResponse.json({ success: true, newDn });
  } catch (error) {
    return errorResponse(error, 'Computer operation');
  }
}), 'mutation');
