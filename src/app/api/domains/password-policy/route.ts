/**
 * GET /api/domains/password-policy
 *
 * Returns the domain default password policy (maxPwdAge, minPwdAge,
 * minPwdLength, pwdHistoryLength) as a DomainPasswordPolicy object.
 *
 * The route checks the session itself (defense in depth: if the proxy stops
 * matching this prefix, anonymous callers are still refused).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getPasswordPolicy } from '@/lib/services/domain.service';
import { getCurrentUser, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';

export const GET = withRequestContext(async (request: NextRequest) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const policy = await getPasswordPolicy();
    return NextResponse.json(policy);
  } catch (error) {
    console.error('Get password policy error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Password policy') },
      { status: 500 }
    );
  }
});
