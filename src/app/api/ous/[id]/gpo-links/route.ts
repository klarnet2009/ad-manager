import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getAllGPOs, getGPLinksForOU, setGPLinksForOU } from '@/lib/services';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import type { GPLink } from '@/lib/types/gpo';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { scopedDnSchema } from '@/lib/utils/input-validator';
import { getClientIP } from '@/lib/utils/request';
import { changesFrom, decodeId, errorCode, errorText, readErrorResponse } from '../../../_lib/directory-write';

const updateSchema = z.array(z.object({
  gpoId: z.string().min(1),
  enabled: z.boolean().optional(),
  enforced: z.boolean().optional(),
  priority: z.number().int().min(1).optional(),
}).strict()).max(100);

function linkValues(link: GPLink | undefined): Record<string, unknown> {
  return link ? { enabled: link.enabled, enforced: link.enforced, order: link.order + 1 } : {};
}

function normalizeGuid(value: string): string {
  return value.replace(/[{}]/g, '').toLowerCase();
}

export const GET = withRequestContext(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const { id } = await context.params;
    const ouDn = scopedDnSchema.parse(decodeId(id));
    const [{ links }, gpos] = await Promise.all([getGPLinksForOU(ouDn), getAllGPOs()]);
    const names = new Map(gpos.map(gpo => [normalizeGuid(gpo.id), gpo.displayName || gpo.cn]));
    const data = links.map(link => ({
      gpoId: link.gpoGuid,
      gpoName: names.get(normalizeGuid(link.gpoGuid)) || link.gpoGuid,
      policyType: 'GroupPolicy',
      enabled: link.enabled,
      enforced: link.enforced,
      priority: link.order + 1,
    }));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return readErrorResponse(error, 'Get OU GPO links', { success: false });
  }
});

export const PUT = withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();
  if (!hasPermission(user, 'canManageGroupPolicies')) {
    return forbiddenResponse('You do not have permission to manage group policies');
  }

  try {
    const { id } = await context.params;
    const ouDn = scopedDnSchema.parse(decodeId(id));
    const updates = updateSchema.parse(await request.json());
    const current = await getGPLinksForOU(ouDn);
    const links = [...current.links].sort((a, b) => a.order - b.order);
    for (const update of updates) {
      const index = links.findIndex(link => normalizeGuid(link.gpoGuid) === normalizeGuid(update.gpoId));
      if (index < 0) continue;
      const [existing] = links.splice(index, 1);
      const changed = {
        ...existing,
        enabled: update.enabled ?? existing.enabled,
        enforced: update.enforced ?? existing.enforced,
      };
      const target = update.priority === undefined
        ? Math.min(index, links.length)
        : Math.min(update.priority - 1, links.length);
      links.splice(target, 0, changed);
    }
    const before = new Map(current.links.map(link => [link.gpoGuid, link]));
    const reordered = links.map((link, order) => ({ ...link, order }));
    const changed = reordered.filter(link => {
      const old = before.get(link.gpoGuid);
      return old?.enabled !== link.enabled || old?.enforced !== link.enforced || old?.order !== link.order;
    });
    const logChanges = (outcome: { success?: boolean; errorMessage?: string }) =>
      Promise.all(changed.map(link =>
        logAuditEvent('gpo_link_modified', 'gpo', link.gpoGuid, auditActor(user), {
          objectDn: link.gpoDn,
          relatedDn: ouDn,
          performedByDn: user.dn,
          details: `Link on ${ouDn}: enabled=${link.enabled}, enforced=${link.enforced}, order=${link.order + 1}`,
          changes: changesFrom(linkValues(before.get(link.gpoGuid)), linkValues(link)),
          ipAddress: getClientIP(request),
          ...outcome,
        })
      ));

    try {
      await setGPLinksForOU(ouDn, reordered, current.raw);
    } catch (error) {
      await logChanges({ success: false, errorMessage: error instanceof Error ? error.message : String(error) });
      throw error;
    }
    await logChanges({});
    const data = updates.map(update => ({
      gpoId: update.gpoId,
      updated: links.some(link => normalizeGuid(link.gpoGuid) === normalizeGuid(update.gpoId)),
      enabled: update.enabled,
      enforced: update.enforced,
      priority: update.priority,
    }));
    return NextResponse.json({ success: true, data, message: `Updated ${data.filter(item => item.updated).length} GPO link(s)` });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorText(error, 'Update OU GPO links'), code: errorCode(error) },
      { status: 400 },
    );
  }
});
