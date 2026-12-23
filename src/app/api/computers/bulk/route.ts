import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { deleteComputer, disableComputer, enableComputer, moveComputer } from '@/lib/services/computer.service';
import type { ErrorCode } from '@/lib/types';
import { withRateLimit } from '@/lib/utils/api-protection';
import { validateConfirmation } from '@/lib/utils/confirmation';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { scopedDnSchema } from '@/lib/utils/input-validator';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse, type Permission } from '@/lib/utils/rbac';
import {
  assertBulkAllowed,
  assertIsContainer,
  assertMayModify,
  assertMayMoveTo,
  audited,
  confirmDelete,
  errorCode,
  errorResponse,
  errorText,
  movedDn,
  parseBody,
  resolveTarget,
  RouteError,
  type WriteEvent,
} from '../../_lib/directory-write';

const bodySchema = z.object({
  action: z.enum(['enable', 'disable', 'delete', 'move']),
  ids: z.array(scopedDnSchema).min(1, 'No computers specified').max(200, 'Too many computers in one batch'),
  targetOU: scopedDnSchema.optional(),
  // Checked by validateConfirmation() for deletes.
  confirm: z.boolean().optional(),
  confirmName: z.string().max(256).optional(),
  reason: z.string().max(500).optional(),
}).strict();

/** The same permissions as the routes for a single computer. */
const REQUIRED_PERMISSION = {
  enable: 'canEnableDisableUsers',
  disable: 'canEnableDisableUsers',
  delete: 'canDeleteUsers',
  move: 'canManageComputers',
} satisfies Record<string, Permission>;

export const POST = withRateLimit(withCSRFValidation(async (request: NextRequest) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();

  try {
    const body = await parseBody(request, bodySchema);
    const { action, ids, targetOU } = body;
    if (!hasPermission(currentUser, REQUIRED_PERMISSION[action])) {
      return forbiddenResponse('You do not have permission to perform this operation');
    }
    assertBulkAllowed(currentUser, ids.length);
    if (action === 'delete') validateConfirmation(body);
    if (action === 'move') {
      if (!targetOU) throw new RouteError('Target OU is required for move operation', 400);
      assertMayMoveTo(currentUser, targetOU);
      await assertIsContainer(targetOU);
    }

    const events: Record<typeof action, Pick<WriteEvent, 'action' | 'details'>> = {
      enable: { action: 'computer_enabled', details: 'Enabled computer account' },
      disable: { action: 'computer_disabled', details: 'Disabled computer account' },
      delete: { action: 'computer_deleted', details: 'Deleted computer account' },
      move: { action: 'computer_modified', details: `Moved computer to ${targetOU}` },
    };
    const write = {
      enable: enableComputer,
      disable: disableComputer,
      delete: deleteComputer,
      move: (dn: string) => moveComputer(dn, targetOU!),
    }[action];

    const results: { computer: string; success: boolean; error?: string; code?: ErrorCode }[] = [];
    for (const dn of ids) {
      try {
        // Checks run inside the audited write, so a refused item is recorded too.
        await audited(
          request,
          currentUser,
          {
            ...events[action],
            objectType: 'computer',
            objectName: rdnValue(dn),
            objectDn: dn,
            relatedDn: action === 'move' ? movedDn(dn, targetOU!) : undefined,
            reason: body.reason,
          },
          async () => {
            const target = await resolveTarget('computer', dn);
            await assertMayModify(currentUser, target.dn);
            if (action === 'delete') {
              if (target.isDomainController) {
                throw new RouteError('A domain controller cannot be deleted here. Demote the server instead', 403);
              }
              await confirmDelete(body, target, '', ids.length);
            }
            await write(target.dn);
          }
        );
        results.push({ computer: dn, success: true });
      } catch (error) {
        results.push({ computer: dn, success: false, error: errorText(error, 'Bulk computer op'), code: errorCode(error) });
      }
    }

    const success = results.filter((result) => result.success).length;
    return NextResponse.json({
      results,
      summary: { total: ids.length, success, failed: ids.length - success },
    });
  } catch (error) {
    return errorResponse(error, 'Bulk operation');
  }
}), 'mutation');
