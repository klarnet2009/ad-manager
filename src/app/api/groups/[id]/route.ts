import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGroup, getGroupBySamAccountName, updateGroup, deleteGroup } from '@/lib/services';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { objectIdSchema, optionalDnAttributeSchema, scopedDnSchema } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import {
  assertMayModify,
  audited,
  changesFrom,
  confirmDelete,
  decodeId,
  errorResponse,
  parseBody,
  readErrorResponse,
  resolveTarget,
} from '../../_lib/directory-write';
import { changeGroupMembers } from '../../_lib/user-groups';

export const GET = withRateLimit(withAuth(async (
  request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> }
) => {
  const params = await context.params;
  try {
    const id = objectIdSchema.parse(decodeId(params.id));
    let group;
    if (id.includes('=')) {
      group = await getGroup(id);
    } else {
      group = await getGroupBySamAccountName(id);
    }
    return NextResponse.json(group);
  } catch (error) {
    return readErrorResponse(error, 'Get group');
  }
}), 'standard');

// The first two are UpdateGroupInput in src/lib/types/group.ts.
const updateGroupBodySchema = z.object({
  description: z.string().max(1024).optional(),
  managedBy: optionalDnAttributeSchema,
  addMembers: z.array(scopedDnSchema).max(500, 'At most 500 members can be added at once').default([]),
  removeMembers: z.array(scopedDnSchema).max(500, 'At most 500 members can be removed at once').default([]),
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
    const { addMembers, removeMembers, ...fields } = await parseBody(request, updateGroupBodySchema);
    const memberChanges = addMembers.length + removeMembers.length;
    if (memberChanges > 0 && !hasPermission(currentUser, 'canManageSecurityGroups')) {
      return forbiddenResponse('You do not have permission to modify group membership');
    }
    const target = await resolveTarget('group', (await context.params).id, ['description', 'managedBy']);
    const updates = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const names = Object.keys(updates);

    // Without members the write is also recorded when it changes nothing, as for the other objects.
    if (names.length > 0 || memberChanges === 0) {
      await audited(
        request,
        currentUser,
        {
          action: 'group_modified',
          objectType: 'group',
          objectName: target.name,
          objectDn: target.dn,
          details: `Updated group attributes: ${names.join(', ') || 'none'}`,
          changes: changesFrom(target.current, updates),
        },
        async () => {
          await assertMayModify(currentUser, target.dn);
          await updateGroup(target.dn, updates);
        }
      );
    }

    const members = await changeGroupMembers(request, currentUser, target, addMembers, removeMembers);
    if (members.warnings.length > 0 && members.changed === 0 && names.length === 0) {
      return NextResponse.json({ error: members.warnings.join('; '), code: 'refused' }, { status: 400 });
    }
    return NextResponse.json({ success: true, warnings: members.warnings });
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
