import { NextRequest, NextResponse } from 'next/server';
import { listExpiringPasswords } from '@/lib/services';
import { withRateLimit } from '@/lib/utils/api-protection';
import { paginationSchema, searchParamsSchema } from '@/lib/utils/input-validator';
import { withAuth } from '@/lib/utils/rbac';
import { readErrorResponse } from '../../_lib/directory-write';

// GET /api/users/expiring — server-side filtered
// list of accounts whose passwords expire within `days`. Requires a session and
// is rate limited. Like the user list, it needs no separate permission.
export const GET = withRateLimit(withAuth(async (request: NextRequest, _user) => {
  try {
    const { searchParams } = new URL(request.url);

    const pagination = paginationSchema.parse({
      page: searchParams.get('page') || '1',
      pageSize: searchParams.get('pageSize') || '20',
    });

    const search = searchParamsSchema.parse({
      search: searchParams.get('search') || undefined,
    });

    const daysRaw = parseInt(searchParams.get('days') || '30', 10);
    const days = Number.isFinite(daysRaw) ? daysRaw : 30;

    const expired = searchParams.get('expired');

    const result = await listExpiringPasswords({
      days,
      ...((expired === 'true' || expired === 'false') && { expired: expired === 'true' }),
      page: pagination.page,
      pageSize: pagination.pageSize,
      sortBy: searchParams.get('sortBy') || 'daysUntilExpiry',
      sortOrder: (searchParams.get('sortOrder') || 'asc') as 'asc' | 'desc',
      search: search.search,
    });

    return NextResponse.json(result);
  } catch (error) {
    return readErrorResponse(error, 'List expiring passwords');
  }
}), 'standard');
