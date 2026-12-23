import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getOU, updateOU, deleteOU } from '@/lib/services';
import { validateConfirmation } from '@/lib/utils/confirmation';
import { validateObjectId } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { audited, decodeId, errorResponse, parseBody, resolveTarget } from '../../_lib/directory-write';

export const GET = withRateLimit(withAuth(async (
  request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> }
) => {
  const params = await context.params;
  try {
    const id = validateObjectId(decodeId(params.id));
    const ou = await getOU(id);
    return NextResponse.json(ou);
  } catch (error) {
    console.error('Get OU error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Get OU') },
      { status: 404 }
    );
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
    const target = await resolveTarget('ou', (await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: 'ou_modified',
        objectType: 'ou',
        objectName: target.name,
        objectDn: target.dn,
        details: `Updated OU attributes: ${Object.keys(parsed).join(', ') || 'none'}`,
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
