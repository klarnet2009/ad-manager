import { NextRequest, NextResponse } from 'next/server';
import { getGroupMembers, addMember, removeMember } from '@/lib/services';
import { getCurrentUser, hasAllPermissions, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { groupMemberBodySchema } from '@/lib/utils/input-validator';
import { assertMayModify, audited, decodeId, errorResponse, parseBody, resolveTarget, RouteError } from '../../../_lib/directory-write';

export const GET = withRequestContext(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  // Require auth: group membership is sensitive metadata.
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  const params = await context.params;
  try {
    const members = await getGroupMembers(decodeId(params.id));
    return NextResponse.json({ members });
  } catch (error) {
    console.error('Get group members error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Get group members') },
      { status: 500 }
    );
  }
});

async function changeMember(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
  add: boolean
): Promise<NextResponse> {
  // RBAC: Check permission to edit group membership and manage security groups
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasAllPermissions(currentUser, ['canEditGroups', 'canManageSecurityGroups'])) {
    return forbiddenResponse('You do not have permission to modify security group membership');
  }

  try {
    // memberDn must be in scope, also on the DELETE query path.
    let memberDn: string;
    if (add) {
      ({ memberDn } = await parseBody(request, groupMemberBodySchema));
    } else {
      const parsed = groupMemberBodySchema.safeParse({
        memberDn: new URL(request.url).searchParams.get('memberDn') ?? '',
      });
      if (!parsed.success) throw new RouteError(parsed.error.issues[0].message, 400);
      memberDn = parsed.data.memberDn;
    }

    const group = await resolveTarget('group', (await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: add ? 'group_member_added' : 'group_member_removed',
        objectType: 'group',
        objectName: group.name,
        objectDn: group.dn,
        details: add
          ? `Added ${rdnValue(memberDn)} to group (${memberDn})`
          : `Removed ${rdnValue(memberDn)} from group (${memberDn})`,
      },
      async () => {
        await assertMayModify(currentUser, group.dn, memberDn);
        await (add ? addMember : removeMember)(group.dn, memberDn);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, add ? 'Add group member' : 'Remove group member');
  }
}

export const POST = withCSRFValidation(
  (request: NextRequest, context: { params: Promise<{ id: string }> }) => changeMember(request, context, true)
);

export const DELETE = withCSRFValidation(
  (request: NextRequest, context: { params: Promise<{ id: string }> }) => changeMember(request, context, false)
);
