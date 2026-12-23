import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getOU, updateOU, deleteOU, withLinkedPolicies } from '@/lib/services';
import { validateConfirmation } from '@/lib/utils/confirmation';
import { objectIdSchema } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { audited, changesFrom, decodeId, errorResponse, parseBody, readErrorResponse, resolveTarget } from '../../_lib/directory-write';

export const GET = withRateLimit(withAuth(async (
  request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> }
) => {
  const params = await context.params;
  try {
    const id = objectIdSchema.parse(decodeId(params.id));
    const [ou] = await withLinkedPolicies([await getOU(id)]);
    return NextResponse.json(ou);
  } catch (error) {
    return readErrorResponse(error, 'Get OU');
  }
}), 'standard');

// Body schema for OU update (currently only description)
const updateOUBodySchema = z.object({
  description: z.string().max(1024).optional(),
}).strict();

export const PUT = withRateLimit(withCSRFValidation(async (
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
    const parsed = await parseBody(request, updateOUBodySchema);
    const target = await resolveTarget('ou', (await context.params).id, ['description']);
    await audited(
      request,
      currentUser,
      {
        action: 'ou_modified',
        objectType: 'ou',
        objectName: target.name,
        objectDn: target.dn,
        details: `Updated OU attributes: ${Object.keys(parsed).join(', ') || 'none'}`,
        changes: changesFrom(target.current, parsed),
      },
      () => updateOU(target.dn, parsed)
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'OU operation');
  }
}), 'mutation');

export const DELETE = withRateLimit(withCSRFValidation(async (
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
    const body = await request.json().catch(() => undefined);
    const { reason } = validateConfirmation(body, 'Administrative action: OU deletion');
    const target = await resolveTarget('ou', (await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: 'ou_deleted',
        objectType: 'ou',
        objectName: target.name,
        objectDn: target.dn,
        details: 'Deleted OU',
        reason,
      },
      () => deleteOU(target.dn)
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'OU operation');
  }
}), 'mutation');
