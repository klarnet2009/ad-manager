import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withLdap } from '@/lib/ldap/client';
import { escapeLDAPFilter } from '@/lib/ldap/queries';
import { domainRootDn } from '@/lib/ldap/utils';
import type { SessionUser } from '@/lib/types';
import { listGroups, createGroup } from '@/lib/services';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { optionalDnAttributeSchema, paginationSchema, scopedDnSchema, searchParamsSchema } from '@/lib/utils/input-validator';
import { assertIsContainer, assertMayMoveTo, audited, errorResponse, parseBody, readErrorResponse, RouteError } from '../_lib/directory-write';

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
      groupScope: searchParams.get('groupScope') || undefined,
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
    return readErrorResponse(error, 'List groups');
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
  ou: scopedDnSchema.optional(),
}).strict();

/**
 * Role settings may name a group by its cn, and a name that several groups have
 * is ignored. AD only keeps a cn unique within one container.
 */
async function assertMayUseGroupName(user: SessionUser, ...names: string[]): Promise<void> {
  if (user.role === 'admin') return;
  const { searchEntries } = await withLdap(
    (client) =>
      client.search(domainRootDn(), {
        scope: 'sub',
        filter: `(&(objectClass=group)(|${names.map((name) => `(cn=${escapeLDAPFilter(name)})`).join('')}))`,
        attributes: ['1.1'],
      }),
    { idempotent: true }
  );
  if (searchEntries.length > 0) {
    throw new RouteError('A group with this name already exists in the domain. Choose another name', 409, 'name_taken');
  }
}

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
    // The new group's RDN is its samAccountName.
    await assertMayUseGroupName(currentUser, parsed.samAccountName, parsed.cn);
    if (parsed.ou) {
      assertMayMoveTo(currentUser, parsed.ou);
      await assertIsContainer(parsed.ou);
    }
    const result = await audited(
      request,
      currentUser,
      {
        action: 'group_created',
        objectType: 'group',
        objectName: parsed.samAccountName,
        details: `Created group ${parsed.samAccountName}${parsed.ou ? ` in ${parsed.ou}` : ''}`,
      },
      () => createGroup(parsed)
    );
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Group operation');
  }
}), 'mutation');
