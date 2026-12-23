import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listOUs, createOU, withLinkedPolicies } from '../../../lib/services/ou.service';
import { getLDAPConfig } from '@/lib/ldap';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { scopedDnSchema } from '@/lib/utils/input-validator';
import { audited, errorResponse, parseBody, readErrorResponse } from '../_lib/directory-write';

export const GET = withRateLimit(withAuth(async () => {
    try {
        const ous = await withLinkedPolicies(await listOUs());
        const config = getLDAPConfig();

        return NextResponse.json({
            items: ous,
            total: ous.length,
            baseDN: config.searchBase
        });
    } catch (error) {
        return readErrorResponse(error, 'List OUs');
    }
}), 'search');

// Body schema for OU creation.
// parentDn must be in scope, which excludes CN=Configuration and other partitions.
const createOUBodySchema = z.object({
    name: z.string().trim().min(1, 'OU name is required').max(64, 'OU name too long'),
    parentDn: scopedDnSchema,
    description: z.string().max(1024).optional(),
}).strict();

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
    const currentUser = await getCurrentUser(request);
    if (!currentUser) {
        return unauthorizedResponse();
    }
    if (!hasPermission(currentUser, 'canManageOUs')) {
        return forbiddenResponse('You do not have permission to manage organizational units');
    }

    try {
        const parsed = await parseBody(request, createOUBodySchema);
        const created = await audited(
            request,
            currentUser,
            {
                action: 'ou_created',
                objectType: 'ou',
                objectName: parsed.name,
                details: `Created OU under ${parsed.parentDn}`,
            },
            () => createOU(parsed)
        );
        return NextResponse.json(created, { status: 201 });
    } catch (error) {
        return errorResponse(error, 'OU operation');
    }
}), 'mutation');
