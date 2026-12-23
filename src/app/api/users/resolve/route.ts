import { NextRequest, NextResponse } from 'next/server';
import { resolveDNs } from '@/lib/services/search.service';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { getCurrentUser, unauthorizedResponse } from '@/lib/utils/rbac';
import { resolveDnsBodySchema } from '@/lib/utils/input-validator';
import { parseBody, readErrorResponse } from '../../_lib/directory-write';

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
    // Requires a session and a strict body where every DN sits under
    // LDAP_BASE_DN, so callers cannot probe objects outside the configured base.
    const user = await getCurrentUser(request, { checkAccount: false });
    if (!user) return unauthorizedResponse();

    try {
        const { dns } = await parseBody(request, resolveDnsBodySchema);
        return NextResponse.json({ items: await resolveDNs(dns) });
    } catch (error) {
        return readErrorResponse(error, 'Resolve DNs');
    }
}), 'standard');
