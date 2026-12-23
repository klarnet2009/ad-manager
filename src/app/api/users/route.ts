import { NextRequest, NextResponse } from 'next/server';
import { listUsers, createUser } from '@/lib/services';
import { validatePasswordComplexity } from '@/lib/config/password-policy.config';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRateLimit } from '@/lib/utils/api-protection';
import { createUserBodySchema, paginationSchema, searchParamsSchema } from '@/lib/utils/input-validator';
import {
  assertIsContainer,
  assertMayModify,
  assertMayMoveTo,
  assertMayUseUpn,
  audited,
  errorResponse,
  parseBody,
  readErrorResponse,
} from '../_lib/directory-write';
import { changeUserGroups } from '../_lib/user-groups';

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
      department: searchParams.get('department') || undefined,
      title: searchParams.get('title') || undefined,
      company: searchParams.get('company') || undefined,
      ou: searchParams.get('ou') || undefined,
      status: searchParams.get('status') || undefined,
    });

    const enabled = searchParams.get('enabled') ? searchParams.get('enabled') === 'true' : undefined;

    const result = await listUsers({
      page: pagination.page,
      pageSize: pagination.pageSize,
      sortBy: searchParams.get('sortBy') || 'displayName',
      sortOrder: (searchParams.get('sortOrder') || 'asc') as 'asc' | 'desc',
      enabled,
      ...search,
    });

    return NextResponse.json(result);
  } catch (error) {
    return readErrorResponse(error, 'List users');
  }
}), 'standard');

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
  // RBAC: Check permission to create users
  const user = await getCurrentUser(request);
  if (!user) {
    return unauthorizedResponse();
  }
  if (!hasPermission(user, 'canCreateUsers')) {
    return forbiddenResponse('You do not have permission to create users');
  }

  try {
    const { password, memberOf = [], ...input } = await parseBody(request, createUserBodySchema);

    if (memberOf.length > 0) {
      if (!hasPermission(user, 'canManageSecurityGroups')) {
        return forbiddenResponse('You do not have permission to assign group memberships');
      }
      await assertMayModify(user, ...memberOf);
    }
    if (input.passwordNeverExpires && !hasPermission(user, 'canManagePermissions')) {
      return forbiddenResponse('You do not have permission to change account-control flags');
    }
    if (input.userPrincipalName) await assertMayUseUpn(user, input.userPrincipalName, { samAccountName: input.samAccountName });

    const complexity = validatePasswordComplexity(password);
    if (!complexity.valid) {
      return NextResponse.json({ error: complexity.errors.join('. ') }, { status: 400 });
    }
    if (input.ou) {
      assertMayMoveTo(user, input.ou);
      await assertIsContainer(input.ou);
    }

    const result = await audited(
      request,
      user,
      {
        action: 'user_created',
        objectType: 'user',
        objectName: input.displayName,
        details: `Created user ${input.samAccountName}${input.ou ? ` in ${input.ou}` : ''}`,
      },
      () => createUser(input, password)
    );

    // Groups are added here, not by createUser, so that each one is audited.
    const { warnings } = await changeUserGroups(request, user, result, memberOf, []);
    return NextResponse.json({ ...result, warnings: [...(result.warnings ?? []), ...warnings] }, { status: 201 });
  } catch (error) {
    return errorResponse(error, 'Create user');
  }
}), 'mutation');
