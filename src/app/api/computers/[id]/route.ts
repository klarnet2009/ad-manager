import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getComputer,
  listComputers,
  updateComputer,
  deleteComputer,
} from '@/lib/services/computer.service';
import { optionalDnAttributeSchema, validateObjectId } from '@/lib/utils/input-validator';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import {
  assertMayModify,
  audited,
  confirmDelete,
  decodeId,
  errorResponse,
  parseBody,
  resolveTarget,
  RouteError,
} from '../../_lib/directory-write';

export const GET = withRateLimit(withAuth(async (
  request: NextRequest,
  _user,
  context: { params: Promise<{ id: string }> },
) => {
  const params = await context.params;
  try {
    const id = validateObjectId(decodeId(params.id));
    let computer;
    if (id.includes('=')) {
      computer = await getComputer(id);
    } else {
      const result = await listComputers({ search: id });
      computer = result.items.find(c =>
        c.samAccountName?.toLowerCase() === id.toLowerCase() ||
        c.name.toLowerCase() === id.toLowerCase(),
      );
      if (!computer) throw new Error('Computer not found');
    }
    return NextResponse.json(computer);
  } catch (error) {
    console.error('Get computer error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Get computer') },
      { status: 404 },
    );
  }
}), 'standard');

// Body schema for computer attribute update. The free-text fields are length-capped
// so a runaway client can't bloat AD attributes.
const updateComputerBodySchema = z.object({
  description: z.string().max(1024).optional(),
  location: z.string().max(1024).optional(),
  managedBy: optionalDnAttributeSchema,
}).strict();

export const PUT = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  // Uses the dedicated canManageComputers (admin + operator).
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canManageComputers')) {
    return forbiddenResponse('You do not have permission to modify computers');
  }

  try {
    const parsed = await parseBody(request, updateComputerBodySchema);
    const target = await resolveTarget('computer', (await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: 'computer_modified',
        objectType: 'computer',
        objectName: target.name,
        objectDn: target.dn,
        details: `Updated computer attributes: ${Object.keys(parsed).join(', ') || 'none'}`,
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await updateComputer(target.dn, parsed);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Computer operation');
  }
}), 'mutation');

export const DELETE = withRateLimit(withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  // RBAC: deleting a computer account is destructive. canDeleteUsers is the
  // closest analogue (admin only by default; operator/read_only denied).
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canDeleteUsers')) {
    return forbiddenResponse('You do not have permission to delete computers');
  }

  try {
    const body = await request.json().catch(() => undefined);
    const target = await resolveTarget('computer', (await context.params).id);
    if (target.isDomainController) {
      throw new RouteError('A domain controller cannot be deleted here. Demote the server instead', 403);
    }
    const reason = await confirmDelete(body, target, 'Administrative action: computer deletion');
    await audited(
      request,
      currentUser,
      {
        action: 'computer_deleted',
        objectType: 'computer',
        objectName: target.name,
        objectDn: target.dn,
        details: 'Deleted computer account',
        reason,
      },
      async () => {
        await assertMayModify(currentUser, target.dn);
        await deleteComputer(target.dn);
      }
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Computer operation');
  }
}), 'mutation');
