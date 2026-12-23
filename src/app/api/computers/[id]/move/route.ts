import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { moveComputer } from '@/lib/services/computer.service';
import { scopedDnSchema } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import {
  assertMayModify,
  assertMayMoveTo,
  audited,
  errorResponse,
  parseBody,
  resolveTarget,
} from '../../../_lib/directory-write';

// newParentDn must be inside LDAP_BASE_DN.
const moveBodySchema = z.object({
  newParentDn: scopedDnSchema,
}).strict();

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
    await audited(
      request,
      currentUser,
      {
        action: 'computer_modified',
        objectType: 'computer',
        objectName: target.name,
        objectDn: target.dn,
        details: `Moved computer to ${newParentDn}`,
      },
      async () => {
        assertMayMoveTo(currentUser, newParentDn);
        await assertMayModify(currentUser, target.dn);
        await moveComputer(target.dn, newParentDn);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Computer operation');
  }
}), 'mutation');
