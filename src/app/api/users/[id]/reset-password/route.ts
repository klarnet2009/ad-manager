import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resetUserPassword, setUserPassword } from '@/lib/services';
import { validatePasswordComplexity } from '@/lib/config/password-policy.config';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { validateConfirmation } from '@/lib/utils/confirmation';
import { assertMayModify, audited, errorResponse, parseBody, resolveTarget } from '../../../_lib/directory-write';

// Confirmation fields pass through and are checked by validateConfirmation().
const resetPasswordBodySchema = z.looseObject({
  newPassword: z.string().max(256).optional(),
  forceChangeOnNextLogin: z.boolean().default(true),
});

export const POST = withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  // RBAC: Check permission to reset passwords
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canResetPasswords')) {
    return forbiddenResponse('You do not have permission to reset passwords');
  }

  try {
    const body = await parseBody(request, resetPasswordBodySchema);
    const { newPassword: providedPassword } = body;
    const { reason } = validateConfirmation(body, 'Administrative action: password reset');

    const target = await resolveTarget('user', (await context.params).id);
    // AD does not enforce the change for a password that never expires. The flag
    // would only hide when the password was set, which ends older sessions.
    const forceChangeOnNextLogin = body.forceChangeOnNextLogin && !target.passwordNeverExpires;

    // A user resetting THEIR OWN password through this
    // admin-style endpoint sidesteps the proper self-service flow (which
    // would require step-up auth). Refuse and point them at the right path.
    // NOTE: leaving room for a future explicit self-reset endpoint —
    // until then, the UI shouldn't be calling this on the current session.
    if (target.samAccountName.toLowerCase() === currentUser.samAccountName?.toLowerCase()) {
      return forbiddenResponse('Use the self-service password change flow to reset your own password.');
    }

    if (providedPassword) {
      const complexity = validatePasswordComplexity(providedPassword);
      if (!complexity.valid) {
        return NextResponse.json(
          { error: complexity.errors.join('. ') },
          { status: 400 }
        );
      }
    }

    const generatedPassword = await audited(
      request,
      currentUser,
      {
        action: providedPassword ? 'user_password_changed' : 'user_password_reset',
        objectType: 'user',
        objectName: target.name,
        objectDn: target.dn,
        details:
          (providedPassword ? 'Password was set by administrator' : 'Password was reset') +
          (forceChangeOnNextLogin ? ' with force change on next login' : ''),
        reason,
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        if (!providedPassword) return resetUserPassword(target.dn, forceChangeOnNextLogin);
        await setUserPassword(target.dn, providedPassword, forceChangeOnNextLogin);
        return undefined;
      }
    );

    if (generatedPassword === undefined) {
      // Security: Don't return the password in response
      return NextResponse.json({
        success: true,
        message: 'Password has been set successfully',
        passwordProvided: true,
        forceChangeOnNextLogin
      });
    }

    // Security: Return password only once, with warning
    // In production, consider sending via secure channel (email, SMS)
    return NextResponse.json({
      success: true,
      newPassword: generatedPassword,
      forceChangeOnNextLogin,
      message: 'Password has been reset. Please save or share this password securely - it will not be shown again.',
      warning: 'This password is shown only once. Store it securely.'
    });
  } catch (error) {
    return errorResponse(error, 'Reset password');
  }
});
