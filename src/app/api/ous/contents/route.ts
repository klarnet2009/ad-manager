import { NextRequest, NextResponse } from 'next/server';
import { getOUContents, getOUObjectCounts } from '@/lib/services/ou.service';
import { validateObjectId } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { withAuth } from '@/lib/utils/rbac';

export const GET = withRateLimit(withAuth(async (request: NextRequest, _user) => {
    try {
        const { searchParams } = new URL(request.url);
        const rawDn = searchParams.get('dn');

        if (!rawDn) {
            return NextResponse.json({ error: 'DN is required' }, { status: 400 });
        }

        let dn: string;
        try {
            dn = validateObjectId(rawDn);
        } catch {
            return NextResponse.json({ error: 'Invalid OU identifier' }, { status: 400 });
        }

        const [contents, counts] = await Promise.all([
            getOUContents(dn),
            getOUObjectCounts(dn)
        ]);

        // Group contents by type for the frontend
        const grouped = {
            users: contents.filter(item => item.type === 'user').map(u => ({
                id: u.dn,
                displayName: u.displayName,
                samAccountName: u.samAccountName,
                enabled: u.enabled,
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
            counts
        };

        return NextResponse.json(grouped);
    } catch (error) {
        console.error('Failed to get OU contents:', error);
        return NextResponse.json(
            { error: getSafeErrorMessage(error, 'Get OU contents') },
            { status: 500 }
        );
    }
}), 'search');
