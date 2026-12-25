import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getComputer,
  listComputers,
  updateComputer,
  deleteComputer,
} from '@/lib/services/computer.service';
import { optionalDnAttributeSchema, objectIdSchema } from '@/lib/utils/input-validator';
import { FIELD_LIMITS } from '@/lib/utils/field-limits';
import { withRateLimit } from '@/lib/utils/api-protection';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, withAuth } from '@/lib/utils/rbac';
import {
  assertMayModify,
  audited,
  changesFrom,
  confirmDelete,
  decodeId,
  errorResponse,
  parseBody,
  readErrorResponse,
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
    const id = objectIdSchema.parse(decodeId(params.id));
    let computer;
    if (id.includes('=')) {
      computer = await getComputer(id);
    } else {
      const result = await listComputers({ search: id, pageSize: 1000 });
      computer = result.items.find(c =>
        c.samAccountName?.toLowerCase() === id.toLowerCase() ||
        c.name.toLowerCase() === id.toLowerCase(),
      );
      if (!computer) throw new Error('Computer not found');
    }
    return NextResponse.json(computer);
  } catch (error) {
    return readErrorResponse(error, 'Get computer');
  }
}), 'standard');

// Body schema for computer attribute update. The free-text fields are length-capped
// so a runaway client can't bloat AD attributes.
// One line, as in ADUC: a line break would split the row in lists and exports.
const oneLine = (maxLength: number) => z.string().max(maxLength).transform((text) => text.replace(/\s*[\r\n]+\s*/g, ' ')).optional();
const updateComputerBodySchema = z.object({
  description: oneLine(FIELD_LIMITS.description),
  location: oneLine(FIELD_LIMITS.location),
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
    const target = await resolveTarget('computer', (await context.params).id, ['description', 'location', 'managedBy']);
    await audited(
      request,
      currentUser,
      {
        action: 'computer_modified',
        objectType: 'computer',
        objectName: target.name,
        objectDn: target.dn,
        details: `Updated computer attributes: ${Object.keys(parsed).join(', ') || 'none'}`,
        changes: changesFrom(target.current, parsed),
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
