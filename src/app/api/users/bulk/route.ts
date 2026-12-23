import { NextRequest, NextResponse } from 'next/server';
import { enableUser, disableUser, deleteUser, addUserToGroup, removeUserFromGroup, moveUser } from '@/lib/services';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, type Permission } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { bulkUsersBodySchema } from '@/lib/utils/input-validator';
import type { ErrorCode } from '@/lib/types';
import { validateConfirmation } from '@/lib/utils/confirmation';
import { rdnValue } from '@/lib/utils/dn-helpers';
import {
  assertBulkAllowed,
  assertIsContainer,
  assertMayModify,
  assertMayMoveTo,
  audited,
  confirmDelete,
  errorCode,
  errorResponse,
  errorText,
  movedDn,
  parseBody,
  resolveTarget,
  RouteError,
  type WriteEvent,
} from '../../_lib/directory-write';

const REQUIRED_PERMISSION = {
  enable: 'canEnableDisableUsers',
  disable: 'canEnableDisableUsers',
  delete: 'canDeleteUsers',
  addToGroup: 'canManageSecurityGroups',
  removeFromGroup: 'canManageSecurityGroups',
  move: 'canEditUsers',
} satisfies Record<string, Permission>;

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }

  try {
    // Parse with a strict schema. Every DN in `users`,
    // `groupDn`, `targetOU` is scope-checked against LDAP_BASE_DN, so a caller
    // cannot reach into CN=Configuration / sibling forests, and the batch
    // size is capped at 200 to bound runtime + audit-log spam.
    const body = await parseBody(request, bulkUsersBodySchema);
    const { operation, users, groupDn, targetOU } = body;

    if (!hasPermission(currentUser, REQUIRED_PERMISSION[operation])) {
      return forbiddenResponse('You do not have permission to perform this operation');
    }
    assertBulkAllowed(currentUser, users.length);
    if (operation === 'delete') validateConfirmation(body);
    if (operation === 'addToGroup' || operation === 'removeFromGroup') {
      if (!groupDn) throw new RouteError('Group DN is required for group operations', 400);
      await resolveTarget('group', groupDn);
      await assertMayModify(currentUser, groupDn);
    }
    if (operation === 'move') {
      if (!targetOU) throw new RouteError('Target OU is required for move operation', 400);
      assertMayMoveTo(currentUser, targetOU);
      await assertIsContainer(targetOU);
    }

    const events: Record<typeof operation, Pick<WriteEvent, 'action' | 'details'>> = {
      enable: { action: 'user_enabled', details: 'Enabled user account' },
      disable: { action: 'user_disabled', details: 'Disabled user account' },
      delete: { action: 'user_deleted', details: 'Deleted user' },
      addToGroup: { action: 'group_member_added', details: `Added user to group: ${groupDn}` },
      removeFromGroup: { action: 'group_member_removed', details: `Removed user from group: ${groupDn}` },
      move: { action: 'object_moved', details: `Moved user to ${targetOU}` },
    };
    const write = {
      enable: enableUser,
      disable: disableUser,
      delete: deleteUser,
      addToGroup: (dn: string) => addUserToGroup(dn, groupDn!),
      removeFromGroup: (dn: string) => removeUserFromGroup(dn, groupDn!),
      move: (dn: string) => moveUser(dn, targetOU!),
    }[operation];

    const results: { user: string; success: boolean; error?: string; code?: ErrorCode }[] = [];
    for (const userDn of users) {
      try {
        // Checks run inside the audited write, so a refused item is recorded too.
        await audited(
          request,
          currentUser,
          {
            ...events[operation],
            objectType: 'user',
            objectName: rdnValue(userDn),
            objectDn: userDn,
            relatedDn: operation === 'move' ? movedDn(userDn, targetOU!) : operation.endsWith('Group') ? groupDn : undefined,
            reason: body.reason,
          },
          async () => {
            const target = await resolveTarget('user', userDn);
            await assertMayModify(currentUser, target.dn);
            if (operation === 'delete') await confirmDelete(body, target, '', users.length);
            await write(target.dn);
          }
        );
        results.push({ user: userDn, success: true });
      } catch (error) {
        results.push({ user: userDn, success: false, error: errorText(error, 'Bulk user op'), code: errorCode(error) });
      }
    }

    const success = results.filter((result) => result.success).length;
    return NextResponse.json({
      results,
      summary: { total: users.length, success, failed: users.length - success },
    });
  } catch (error) {
    return errorResponse(error, 'Bulk operation');
  }
}), 'mutation');
