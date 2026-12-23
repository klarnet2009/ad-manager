import { NextRequest, NextResponse } from 'next/server';
import { getUPNSuffixes } from '@/lib/services';
import { getCurrentUser, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';

export const GET = withRequestContext(async (request: NextRequest) => {
    // Require authentication. UPN suffixes reveal the
    // configured email/sign-in domains.
    const user = await getCurrentUser(request);
    if (!user) return unauthorizedResponse();

    try {
        const suffixes = await getUPNSuffixes();
        return NextResponse.json(suffixes);
    } catch (error) {
        console.error('Failed to get UPN suffixes:', error);
        return NextResponse.json(
            { error: getSafeErrorMessage(error, 'UPN suffixes') },
            { status: 500 }
        );
    }
});
