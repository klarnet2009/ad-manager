import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { unlockUser } from '@/lib/services';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { assertMayModify, audited, errorResponse, parseBody, resolveTarget } from '../../../_lib/directory-write';

const unlockBodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
}).strict();

export const POST = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  // Unlocking gives back a sign-in, like a password reset, so it needs the same permission.
  if (!hasPermission(currentUser, 'canResetPasswords')) {
    return forbiddenResponse('You do not have permission to unlock users');
  }

  try {
    const { reason } = await parseBody(request, unlockBodySchema);
    const target = await resolveTarget('user', (await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: 'user_unlocked',
        objectType: 'user',
        objectName: target.name,
        objectDn: target.dn,
        details: 'Unlocked user account',
        reason,
        changes: { lockedAt: { old: target.lockedAt?.toISOString() ?? null, new: null } },
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await unlockUser(target.dn);
      }
    );
    return NextResponse.json({ success: true, wasLocked: target.lockedAt !== null });
  } catch (error) {
    return errorResponse(error, 'Unlock user');
  }
}), 'mutation');
