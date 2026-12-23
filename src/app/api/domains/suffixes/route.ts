import { NextRequest, NextResponse } from 'next/server';
import { getUPNSuffixes } from '@/lib/services';
import { getCurrentUser, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { readErrorResponse } from '../../_lib/directory-write';

export const GET = withRequestContext(async (request: NextRequest) => {
    // Require authentication. UPN suffixes reveal the
    // configured email/sign-in domains.
    const user = await getCurrentUser(request);
    if (!user) return unauthorizedResponse();

    try {
        const suffixes = await getUPNSuffixes();
        return NextResponse.json(suffixes);
    } catch (error) {
        return readErrorResponse(error, 'UPN suffixes');
    }
});
