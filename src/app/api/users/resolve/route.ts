import { NextRequest, NextResponse } from 'next/server';
import { resolveDNs } from '@/lib/services/search.service';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { getCurrentUser, unauthorizedResponse } from '@/lib/utils/rbac';
import { resolveDnsBodySchema } from '@/lib/utils/input-validator';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
    // Requires a session and a strict body where every DN sits under
    // LDAP_BASE_DN, so callers cannot probe objects outside the configured base.
    const user = await getCurrentUser(request, { checkAccount: false });
    if (!user) return unauthorizedResponse();

    let parsed;
    try {
        const rawBody = await request.json();
        parsed = resolveDnsBodySchema.parse(rawBody);
    } catch (err: any) {
        return NextResponse.json(
            { error: err?.issues?.[0]?.message || 'Invalid resolve request' },
            { status: 400 }
        );
    }

    try {
        const items = await resolveDNs(parsed.dns);
        return NextResponse.json({ items });
    } catch (error) {
        console.error('Resolve objects error:', error);
        return NextResponse.json(
            { error: getSafeErrorMessage(error, 'Resolve DNs') },
            { status: 500 }
        );
    }
}), 'standard');
