import { NextRequest, NextResponse } from 'next/server';
import { enableUser } from '@/lib/services';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { validateConfirmation } from '@/lib/utils/confirmation';
import { assertMayModify, audited, errorResponse, resolveTarget } from '../../../_lib/directory-write';

export const POST = withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  // RBAC: Check permission to enable/disable users
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canEnableDisableUsers')) {
    return forbiddenResponse('You do not have permission to enable users');
  }

  try {
    const body = await request.json().catch(() => undefined);
    const { reason } = validateConfirmation(body, 'Administrative action: user enable');
    const target = await resolveTarget('user', (await context.params).id);

    await audited(
      request,
      currentUser,
      {
        action: 'user_enabled',
        objectType: 'user',
        objectName: target.name,
        objectDn: target.dn,
        details: 'Enabled user account',
        reason,
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await enableUser(target.dn);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'User operation');
  }
});
