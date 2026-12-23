import { NextRequest, NextResponse } from 'next/server';
import { listComputers } from '@/lib/services/computer.service';
import { withRateLimit } from '@/lib/utils/api-protection';
import { paginationSchema, searchParamsSchema } from '@/lib/utils/input-validator';
import { withAuth } from '@/lib/utils/rbac';

export const GET = withRateLimit(withAuth(async (request: NextRequest, _user) => {
    try {
        const { searchParams } = new URL(request.url);
        
        // Validate pagination
        const pagination = paginationSchema.parse({
            page: searchParams.get('page') || '1',
            pageSize: searchParams.get('pageSize') || '20',
        });

        // Validate search parameters
        const search = searchParamsSchema.parse({
            search: searchParams.get('search') || undefined,
            operatingSystem: searchParams.get('operatingSystem') || undefined,
        });

        const enabled = searchParams.get('enabled');

        const result = await listComputers({
            page: pagination.page,
            pageSize: pagination.pageSize,
            sortBy: searchParams.get('sortBy') || 'cn',
            sortOrder: (searchParams.get('sortOrder') || 'asc') as 'asc' | 'desc',
            enabled: enabled === 'true' ? true : enabled === 'false' ? false : undefined,
            ...search,
        });

        return NextResponse.json(result);
    } catch (error) {
        console.error('List computers error:', error);
        return NextResponse.json(
            { error: 'Invalid search parameters' },
            { status: 400 }
        );
    }
}), 'search');
