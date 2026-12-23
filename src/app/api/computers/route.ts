import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listComputers } from '@/lib/services/computer.service';
import { withRateLimit } from '@/lib/utils/api-protection';
import { paginationSchema, searchParamsSchema } from '@/lib/utils/input-validator';
import { withAuth } from '@/lib/utils/rbac';
import { readErrorResponse } from '../_lib/directory-write';

const kindSchema = z.enum(['dc', 'server', 'workstation']).optional();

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
            ou: searchParams.get('ou') || undefined,
        });

        const kind = kindSchema.parse(searchParams.get('kind') || undefined);
        const enabled = searchParams.get('enabled');

        const result = await listComputers({
            page: pagination.page,
            pageSize: pagination.pageSize,
            sortBy: searchParams.get('sortBy') || 'cn',
            sortOrder: (searchParams.get('sortOrder') || 'asc') as 'asc' | 'desc',
            kind,
            enabled: enabled === 'true' ? true : enabled === 'false' ? false : undefined,
            ...search,
        });

        return NextResponse.json(result);
    } catch (error) {
        return readErrorResponse(error, 'List computers');
    }
}), 'search');
