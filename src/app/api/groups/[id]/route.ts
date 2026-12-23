import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGroup, getGroupBySamAccountName, updateGroup, deleteGroup } from '@/lib/services';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { optionalDnAttributeSchema, validateObjectId } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import {
  assertMayModify,
  audited,
  confirmDelete,
  decodeId,
  errorResponse,
  parseBody,
  resolveTarget,
} from '../../_lib/directory-write';

export const GET = withRateLimit(withAuth(async (
  request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> }
) => {
  const params = await context.params;
  try {
    const id = validateObjectId(decodeId(params.id));
    let group;
    if (id.includes('=')) {
      group = await getGroup(id);
    } else {
      group = await getGroupBySamAccountName(id);
    }
    return NextResponse.json(group);
  } catch (error) {
    console.error('Get group error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Get group') },
      { status: 404 }
    );
  }
}), 'standard');

// Zod body schema for group updates. UpdateGroupInput in
// src/lib/types/group.ts currently accepts only description + managedBy;
// keep this in sync if more fields land server-side.
const updateGroupBodySchema = z.object({
  description: z.string().max(1024).optional(),
  managedBy: optionalDnAttributeSchema,
}).strict();

export const PUT = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  // Enforce RBAC and audit on group mutations.
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canEditGroups')) {
    return forbiddenResponse('You do not have permission to edit groups');
  }

  try {
    const parsed = await parseBody(request, updateGroupBodySchema);
    const target = await resolveTarget('group', (await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: 'group_modified',
        objectType: 'group',
        objectName: target.name,
        objectDn: target.dn,
        details: `Updated group attributes: ${Object.keys(parsed).join(', ') || 'none'}`,
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await updateGroup(target.dn, parsed);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Group operation');
  }
}), 'mutation');

export const DELETE = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canDeleteGroups')) {
    return forbiddenResponse('You do not have permission to delete groups');
  }

  try {
    const body = await request.json().catch(() => undefined);
    const target = await resolveTarget('group', (await context.params).id);
    const reason = await confirmDelete(body, target, 'Administrative action: group deletion');
    await audited(
      request,
      currentUser,
      {
        action: 'group_deleted',
        objectType: 'group',
        objectName: target.name,
        objectDn: target.dn,
        details: 'Deleted group',
        reason,
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await deleteGroup(target.dn);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Group operation');
  }
}), 'mutation');
