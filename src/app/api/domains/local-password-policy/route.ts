import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { PasswordPolicy } from '@/lib/config/password-policy.config';
import { setAppSettings } from '@/lib/db/sqlite';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import { getCurrentUser, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { getClientIP } from '@/lib/utils/request';
import { directoryUnavailable, requireSession } from '../../auth/webauthn/session';
import { changesFrom, errorResponse, parseBody, RouteError } from '../../_lib/directory-write';

/** Each rule with its key in the database. */
const SETTINGS = {
  minLength: 'password_min_length',
  maxLength: 'password_max_length',
  requireUppercase: 'password_require_uppercase',
  requireLowercase: 'password_require_lowercase',
  requireNumbers: 'password_require_numbers',
  requireSpecialChars: 'password_require_special',
} as const;
type Rule = keyof typeof SETTINGS;

// Scripts may send the digits as text. Plain coercion would also take true as 1.
const lengthSchema = (error: string) =>
  z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)], { error })
    .pipe(z.number().int(error).min(1, error).max(256, error)).optional();
const rulesBodySchema = z.object({
  minLength: lengthSchema('The minimum length must be a whole number from 1 to 256'),
  maxLength: lengthSchema('The maximum length must be a whole number from 1 to 256'),
  requireUppercase: z.boolean().optional(),
  requireLowercase: z.boolean().optional(),
  requireNumbers: z.boolean().optional(),
  requireSpecialChars: z.boolean().optional(),
}).strict();

const savedRules = () =>
  Object.fromEntries((Object.keys(SETTINGS) as Rule[]).map((rule) => [rule, PasswordPolicy[rule]])) as Record<Rule, number | boolean>;

export const GET = withRateLimit(async (request: NextRequest) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  return NextResponse.json(savedRules());
}, 'standard');

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const { user } = session;
  if (user.role !== 'admin') {
    return forbiddenResponse('Only administrators can change password policy settings');
  }
  // This write does not need AD, so nothing else would stop an account that has lost its role.
  if (session.accountSid && session.passwordSetAt === undefined) return directoryUnavailable();

  try {
    const rules = await parseBody(request, rulesBodySchema);
    const saved = savedRules();
    // A request may hold only one of the two, so compare what would apply afterwards.
    if ((rules.minLength ?? Number(saved.minLength)) > (rules.maxLength ?? Number(saved.maxLength))) {
      throw new RouteError('The minimum length cannot be above the maximum length', 400, 'invalid', rules.minLength === undefined ? 'maxLength' : 'minLength');
    }

    const changes = changesFrom(saved, rules);
    if (Object.keys(changes).length > 0) {
      setAppSettings(Object.fromEntries(Object.entries(changes).map(([rule, change]) => [SETTINGS[rule as Rule], String(change.new)])));
      const actor = auditActor(user);
      await logAuditEvent('settings_modified', 'system', 'Password rules', actor, {
        performedByDn: user.dn,
        ipAddress: getClientIP(request),
        details: `Changed the password rules of AD Manager: ${Object.keys(changes).join(', ')}`,
        changes,
        severity: 'warning',
      });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Update local password policy');
  }
}), 'mutation');
