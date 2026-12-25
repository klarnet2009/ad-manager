import { NextRequest, NextResponse } from 'next/server';
import { getOtherObjects, getOUContents, getOUObjectCounts } from '@/lib/services/ou.service';
import { dnSchema } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withAuth } from '@/lib/utils/rbac';
import { readErrorResponse } from '../../_lib/directory-write';

export const GET = withRateLimit(withAuth(async (request: NextRequest, _user) => {
    try {
        const { searchParams } = new URL(request.url);
        const dn = dnSchema.parse(searchParams.get('dn') ?? '');

        const [contents, counts, others] = await Promise.all([
            getOUContents(dn),
            getOUObjectCounts(dn),
            getOtherObjects(dn),
        ]);

        // Group contents by type for the frontend
        const grouped = {
            users: contents.filter(item => item.type === 'user').map(u => ({
                id: u.dn,
                displayName: u.displayName,
                samAccountName: u.samAccountName,
                enabled: u.enabled,
                accountState: u.accountState,
                lockedAt: u.lockedAt,
            })),
            groups: contents.filter(item => item.type === 'group').map(g => ({
                id: g.dn,
                name: g.name,
                groupType: g.groupType,
            })),
            computers: contents.filter(item => item.type === 'computer').map(c => ({
                id: c.dn,
                name: c.name,
                enabled: c.enabled,
            })),
            ous: contents.filter(item => item.type === 'ou').map(o => ({
                id: o.dn,
                name: o.name,
                dn: o.dn,
            })),
            /** Everything else, such as contacts. It counts for "is this OU empty". */
            others,
            counts: { ...counts, other: others.length },
        };

        return NextResponse.json(grouped);
    } catch (error) {
        return readErrorResponse(error, 'Get OU contents');
    }
}), 'search');
