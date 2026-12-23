import { NextRequest, NextResponse } from 'next/server';
import { PasswordPolicy } from '@/lib/config/password-policy.config';
import { setAppSetting } from '@/lib/db/sqlite';
import { getCurrentUser, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { directoryUnavailable, requireSession } from '../../auth/webauthn/session';

export const GET = withRateLimit(async (request: NextRequest) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  return NextResponse.json({
    minLength: PasswordPolicy.minLength,
    maxLength: PasswordPolicy.maxLength,
    requireUppercase: PasswordPolicy.requireUppercase,
    requireLowercase: PasswordPolicy.requireLowercase,
    requireNumbers: PasswordPolicy.requireNumbers,
    requireSpecialChars: PasswordPolicy.requireSpecialChars,
  });
}, 'standard');

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  if (session.user.role !== 'admin') {
    return forbiddenResponse('Only administrators can change password policy settings');
  }
  // This write does not need AD, so nothing else would stop an account that has lost its role.
  if (session.accountSid && session.passwordSetAt === undefined) return directoryUnavailable();

  try {
    const body = await request.json();
    const { minLength, maxLength, requireUppercase, requireLowercase, requireNumbers, requireSpecialChars } = body;

    if (minLength !== undefined) {
      const val = Number(minLength);
      if (isNaN(val) || val < 1 || val > 256) {
        return NextResponse.json({ error: 'Invalid minimum length' }, { status: 400 });
      }
      setAppSetting('password_min_length', String(val));
    }
    if (maxLength !== undefined) {
      const val = Number(maxLength);
      if (isNaN(val) || val < 1 || val > 256) {
        return NextResponse.json({ error: 'Invalid maximum length' }, { status: 400 });
      }
      setAppSetting('password_max_length', String(val));
    }
    if (requireUppercase !== undefined) {
      setAppSetting('password_require_uppercase', requireUppercase ? 'true' : 'false');
    }
    if (requireLowercase !== undefined) {
      setAppSetting('password_require_lowercase', requireLowercase ? 'true' : 'false');
    }
    if (requireNumbers !== undefined) {
      setAppSetting('password_require_numbers', requireNumbers ? 'true' : 'false');
    }
    if (requireSpecialChars !== undefined) {
      setAppSetting('password_require_special', requireSpecialChars ? 'true' : 'false');
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Update local password policy error:', err);
    return NextResponse.json({ error: 'Failed to update local password policy' }, { status: 500 });
  }
}), 'mutation');
