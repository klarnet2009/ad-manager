import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { moveOU } from '@/lib/services';
import { parentDn } from '@/lib/utils/dn-helpers';
import { scopedDnSchema } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { audited, errorResponse, parseBody, resolveTarget } from '../../../_lib/directory-write';

// Body schema for OU move.
// newParentDn must be inside LDAP_BASE_DN.
const moveOUBodySchema = z.object({
  newParentDn: scopedDnSchema,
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
    const { newParentDn } = await parseBody(request, moveOUBodySchema);
    const target = await resolveTarget('ou', (await context.params).id);
    const newDn = await audited(
      request,
      currentUser,
      {
        action: 'ou_moved',
        objectType: 'ou',
        objectName: target.name,
        objectDn: target.dn,
        details: `Moved OU from ${target.dn} to ${newParentDn}`,
        changes: { parent: { old: parentDn(target.dn), new: newParentDn } },
        severity: 'warning',
      },
      () => moveOU(target.dn, newParentDn)
    );
    return NextResponse.json({ success: true, newDn });
  } catch (error) {
    return errorResponse(error, 'OU operation');
  }
}), 'mutation');
