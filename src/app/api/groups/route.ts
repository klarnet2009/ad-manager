import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listGroups, createGroup } from '@/lib/services';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { optionalDnAttributeSchema, paginationSchema, searchParamsSchema } from '@/lib/utils/input-validator';
import { audited, errorResponse, parseBody } from '../_lib/directory-write';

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
      filter: searchParams.get('filter') || undefined,
      ou: searchParams.get('ou') || undefined,
    });

    const groupType = searchParams.get('groupType') || undefined;

    const result = await listGroups({
      page: pagination.page,
      pageSize: pagination.pageSize,
      sortBy: searchParams.get('sortBy') || 'cn',
      sortOrder: (searchParams.get('sortOrder') || 'asc') as 'asc' | 'desc',
      groupType: groupType as any,
      ...search,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('List groups error:', error);
    return NextResponse.json(
      { error: 'Invalid search parameters' },
      { status: 400 }
    );
  }
}), 'search');

// Zod body schema for group creation. Mirrors CreateGroupInput
// (src/lib/types/group.ts) — keep in sync if more fields land.
const createGroupBodySchema = z.object({
  samAccountName: z.string().min(1).max(64),
  cn: z.string().min(1).max(64),
  description: z.string().max(1024).optional(),
  groupType: z.number().int(),
  groupScope: z.number().int(),
  managedBy: optionalDnAttributeSchema,
}).strict();

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
  // RBAC: Check permission to create groups
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canCreateGroups')) {
    return forbiddenResponse('You do not have permission to create groups');
  }

  try {
    const parsed = await parseBody(request, createGroupBodySchema);
    const result = await audited(
      request,
      currentUser,
      {
        action: 'group_created',
        objectType: 'group',
        objectName: parsed.samAccountName,
        details: `Created group ${parsed.samAccountName}`,
      },
      () => createGroup(parsed)
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Group operation');
  }
}), 'mutation');
