import { NextRequest, NextResponse } from 'next/server';
import { disableComputer } from '@/lib/services/computer.service';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { assertMayModify, audited, errorResponse, resolveTarget } from '../../../_lib/directory-write';

export const POST = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  // RBAC: enabling/disabling a computer is a user-management-tier operation.
  // canEnableDisableUsers exists for the symmetric user case — reuse it.
  if (!hasPermission(currentUser, 'canEnableDisableUsers')) {
    return forbiddenResponse('You do not have permission to disable computers');
  }

  try {
    const target = await resolveTarget('computer', (await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: 'computer_disabled',
        objectType: 'computer',
        objectName: target.name,
        objectDn: target.dn,
        details: 'Disabled computer account',
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await disableComputer(target.dn);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Computer operation');
  }
}), 'mutation');
