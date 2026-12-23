import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import {
  getGPOAssignments,
  linkGPOToOU,
  unlinkGPOFromOU,
  getGPOById,
  enableGPLink,
  disableGPLink,
  enforceGPLink,
  unenforceGPLink,
  resolveGpoNameForAudit,
} from '@/lib/services';
import { auditActor } from '@/lib/services/audit.service';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { gpoLinksBodySchema, scopedDnSchema } from '@/lib/utils/input-validator';
import { audited, decodeId, errorCode, errorText, parseBody, readBack, readErrorResponse } from '../../../_lib/directory-write';

// PATCH toggles an EXISTING link's enabled/enforced state on one OU. At least
// one of the two flags must be present; both are applied when both are given.
const gpoLinkPatchSchema = z
  .object({
    targetDN: scopedDnSchema,
    enabled: z.boolean().optional(),
    enforced: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.enabled !== undefined || v.enforced !== undefined, {
    message: 'Provide `enabled` and/or `enforced` to change',
  });

export const GET = withRequestContext(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const assignments = await getGPOAssignments(decodeId((await context.params).id));
    return NextResponse.json({ success: true, data: assignments });
  } catch (error) {
    return readErrorResponse(error, 'Get GPO links', { success: false });
  }
});

export const POST = withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canManageGroupPolicies')) {
    return forbiddenResponse('You do not have permission to manage group policies');
  }

  try {
    // Strict body parse; targetDN must be in scope.
    const parsed = await parseBody(request, gpoLinksBodySchema);
    const id = decodeId((await context.params).id);
    const { targetDN, ...options } = parsed;
    // For the log of a failure. A policy that cannot be read keeps its GUID there.
    const { name, objectDn } = await resolveGpoNameForAudit(id);
    await audited(
      request,
      currentUser,
      {
        action: 'gpo_linked',
        objectType: 'gpo',
        objectName: name,
        objectDn,
        relatedDn: targetDN,
        details: `Linked to ${targetDN}`,
        failureOnly: true,
      },
      () => linkGPOToOU(id, targetDN, options, auditActor(currentUser))
    );
    const links = await readBack('The links', () => getGPOAssignments(id));
    return NextResponse.json({ success: true, ...links }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorText(error, 'Link GPO'), code: errorCode(error) },
      { status: 400 }
    );
  }
});

export const PATCH = withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canManageGroupPolicies')) {
    return forbiddenResponse('You do not have permission to manage group policies');
  }

  try {
    const parsed = await parseBody(request, gpoLinkPatchSchema);
    const id = decodeId((await context.params).id);
    // Resolve the GPO so we toggle by its canonical {GUID}, matching how the
    // link-level service functions compare gpoGuid against the OU's gPLink.
    const gpo = await getGPOById(id);
    const { targetDN, enabled, enforced } = parsed;
    await audited(
      request,
      currentUser,
      {
        action: 'gpo_link_modified',
        objectType: 'gpo',
        objectName: gpo.displayName || gpo.cn,
        objectDn: gpo.dn,
        relatedDn: targetDN,
        details: `Changed link on ${targetDN}`,
        failureOnly: true,
      },
      async () => {
        if (enabled !== undefined) {
          await (enabled ? enableGPLink : disableGPLink)(targetDN, gpo.id, auditActor(currentUser));
        }
        if (enforced !== undefined) {
          await (enforced ? enforceGPLink : unenforceGPLink)(targetDN, gpo.id, auditActor(currentUser));
        }
      }
    );
    const links = await readBack('The links', () => getGPOAssignments(id));
    return NextResponse.json({ success: true, ...links });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorText(error, 'Toggle GPO link'), code: errorCode(error) },
      { status: 400 }
    );
  }
});

export const DELETE = withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) {
    return unauthorizedResponse();
  }
  if (!hasPermission(currentUser, 'canManageGroupPolicies')) {
    return forbiddenResponse('You do not have permission to manage group policies');
  }

  try {
    const id = decodeId((await context.params).id);
    const { searchParams } = new URL(request.url);
    const targetDNRaw = searchParams.get('targetDN');

    if (!targetDNRaw) {
      return NextResponse.json({ success: false, error: 'targetDN is required' }, { status: 400 });
    }

    // Scope-check the query-string DN even on DELETE.
    const targetDN = scopedDnSchema.parse(targetDNRaw);
    // Never a reason to stop: the link of a policy that was deleted must go too.
    const { name, objectDn } = await resolveGpoNameForAudit(id);

    await audited(
      request,
      currentUser,
      {
        action: 'gpo_unlinked',
        objectType: 'gpo',
        objectName: name,
        objectDn,
        relatedDn: targetDN,
        details: `Unlinked from ${targetDN}`,
        failureOnly: true,
      },
      () => unlinkGPOFromOU(id, targetDN, auditActor(currentUser))
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorText(error, 'Unlink GPO'), code: errorCode(error) },
      { status: 400 }
    );
  }
});
