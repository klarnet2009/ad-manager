import { NextRequest, NextResponse } from 'next/server';
import { getUser, getUserBySamAccountName, updateUser, deleteUser } from '@/lib/services';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { objectIdSchema, updateUserBodySchema, UPDATE_USER_UI_ONLY_FIELDS } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { isSameDn } from '@/lib/utils/dn-scope';
import {
  assertMayModify,
  assertMayUseUpn,
  audited,
  changesFrom,
  confirmDelete,
  decodeId,
  errorResponse,
  parseBody,
  readErrorResponse,
  resolveTarget,
  type WriteEvent,
} from '../../_lib/directory-write';
import { changeUserGroups } from '../../_lib/user-groups';

export const GET = withRateLimit(withAuth(async (
  request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> }
) => {
  const params = await context.params;
  try {
    const id = objectIdSchema.parse(decodeId(params.id));

    let user;
    if (id.includes('=')) {
      user = await getUser(id);
    } else {
      user = await getUserBySamAccountName(id);
    }
    return NextResponse.json(user);
  } catch (error) {
    return readErrorResponse(error, 'Get user');
  }
}), 'standard');

export const PUT = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  // RBAC: Check permission to edit users
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canEditUsers')) {
    return forbiddenResponse('You do not have permission to edit users');
  }

  try {
    // Against mass assignment, the strict schema keeps attributes like
    // userAccountControl / unicodePwd / servicePrincipalName out of the update.
    const { memberOf, addGroups, removeGroups, ...fields } = await parseBody(request, updateUserBodySchema);

    // Account-control booleans need canManagePermissions (admin only); the
    // `enabled` flip needs canEnableDisableUsers (admin + operator).
    if (
      (fields.passwordNeverExpires !== undefined || fields.mustChangePassword !== undefined) &&
      !hasPermission(currentUser, 'canManagePermissions')
    ) {
      return forbiddenResponse('You do not have permission to change account-control flags');
    }
    if (
      (fields.enabled !== undefined || fields.accountExpiresAt !== undefined) &&
      !hasPermission(currentUser, 'canEnableDisableUsers')
    ) {
      return forbiddenResponse('You do not have permission to enable/disable users');
    }

    const target = await resolveTarget('user', (await context.params).id);
    const isOwnAccount = target.samAccountName.toLowerCase() === currentUser.samAccountName?.toLowerCase();
    if (fields.accountExpiresAt !== undefined && isOwnAccount && currentUser.role !== 'admin') {
      return forbiddenResponse('Only an administrator can change the end date of your own account.');
    }
    const user = await getUser(target.dn);

    let toAdd = addGroups ?? [];
    let toRemove = removeGroups ?? [];
    // The full memberOf list is the older request form: it also removes groups that
    // were added after the caller loaded the user, so deltas win.
    if (memberOf && !addGroups && !removeGroups) {
      const current = user.memberOf || [];
      toAdd = memberOf.filter((dn) => !current.some((other) => isSameDn(other, dn)));
      toRemove = current.filter((dn) => !memberOf.some((other) => isSameDn(other, dn)));
    }
    if (toAdd.length + toRemove.length > 0 && !hasPermission(currentUser, 'canManageSecurityGroups')) {
      return forbiddenResponse('You do not have permission to modify group membership');
    }

    await assertMayModify(currentUser, target.dn);
    const upn = fields.userPrincipalName;
    if (upn && upn.toLowerCase() !== user.userPrincipalName?.toLowerCase()) {
      await assertMayUseUpn(currentUser, upn, target);
    }

    // Strip UI-only echo fields before handing off to the
    // LDAP layer — they would otherwise show up in audit-log diffs as bogus
    // attribute changes.
    const updates: Record<string, unknown> = Object.fromEntries(
      Object.entries(fields).filter(
        ([key, value]) => value !== undefined && !(UPDATE_USER_UI_ONLY_FIELDS as readonly string[]).includes(key)
      )
    );
    const changedKeys = Object.keys(updates);

    if (changedKeys.length > 0) {
      const { enabled, ...others } = changesFrom(
        { ...user, accountExpiresAt: user.accountExpires?.toISOString() },
        updates
      );
      const event = { objectType: 'user', objectName: target.name, objectDn: target.dn } as const;
      const events: WriteEvent[] = [];
      // Its own event, so that a filter for "User disabled" finds every way to disable an account.
      if (enabled) {
        events.push({
          ...event,
          action: enabled.new ? 'user_enabled' : 'user_disabled',
          details: enabled.new ? 'Enabled user account' : 'Disabled user account',
          changes: { enabled },
        });
      }
      if (Object.keys(others).length > 0 || !enabled) {
        const names = changedKeys.filter((key) => key !== 'enabled' || !enabled);
        events.push({ ...event, action: 'user_modified', details: `Modified attributes: ${names.join(', ')}`, changes: others });
      }
      await audited(request, currentUser, events, () => updateUser(target.dn, updates));
    }

    const groups = await changeUserGroups(
      request,
      currentUser,
      { dn: target.dn, displayName: target.name },
      toAdd,
      toRemove
    );
    if (groups.warnings.length > 0 && groups.changed === 0 && changedKeys.length === 0) {
      return NextResponse.json({ error: groups.warnings.join('; '), code: 'refused' }, { status: 400 });
    }

    return NextResponse.json({ success: true, warnings: groups.warnings });
  } catch (error) {
    return errorResponse(error, 'Update user');
  }
}), 'mutation');

export const DELETE = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  // RBAC: Check permission to delete users
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canDeleteUsers')) {
    return forbiddenResponse('You do not have permission to delete users');
  }

  try {
    const body = await request.json().catch(() => undefined);
    const target = await resolveTarget('user', (await context.params).id);
    const reason = await confirmDelete(body, target, 'Administrative action: user deletion');

    await audited(
      request,
      currentUser,
      {
        action: 'user_deleted',
        objectType: 'user',
        objectName: target.name,
        objectDn: target.dn,
        details: `Deleted user ${target.samAccountName}`,
        reason,
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await deleteUser(target.dn);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Delete user');
  }
}), 'mutation');
