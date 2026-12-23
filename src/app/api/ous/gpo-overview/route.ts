/**
 * OU-centric Group Policy overview
 *
 * GET /api/ous/gpo-overview
 *
 * The per-policy view answers "where is this GPO linked?". This route inverts
 * that: it buckets every GPO link by its target OU/domain so the UI can answer
 * "which policies apply to this OU?" at a glance.
 *
 * Data comes from two already-cached service calls:
 *   - getAssignmentsByGpo() — Map<normalizedGpoGuid, GPOAssignment[]> built from
 *     a single (TTL-cached) full-forest gPLink sweep.
 *   - getAllGPOs()          — used only to resolve each GPO's display name.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getAssignmentsByGpo, getAllGPOs } from '@/lib/services';
import { getCurrentUser, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';

export const dynamic = 'force-dynamic';

type OUGpoLink = {
  gpoId: string;
  gpoName: string;
  enabled: boolean;
  enforced: boolean;
  order: number;
};

type OUGpoOverview = {
  targetDN: string;
  targetName: string;
  targetType: 'domain' | 'ou' | 'unknown';
  links: OUGpoLink[];
};

/** Strip `{}` and lowercase so a braced CN and a bare GUID compare equal. */
function normalizeGuid(value: string): string {
  return value.replace(/[{}]/g, '').toLowerCase();
}

export const GET = withRequestContext(async (request: NextRequest) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  try {
    // Both source calls share the same cached forest sweep underneath; run them
    // concurrently. No extra caching here — getAssignmentsByGpo is TTL-cached.
    const [assignmentsByGpo, gpos] = await Promise.all([
      getAssignmentsByGpo(),
      getAllGPOs(),
    ]);

    // normalizedGuid → display name (displayName preferred, cn as fallback).
    const nameByGuid = new Map<string, string>();
    for (const gpo of gpos) {
      nameByGuid.set(normalizeGuid(gpo.id), gpo.displayName || gpo.cn);
    }

    // Invert: bucket every (gpo → assignments) pair by its target DN.
    const byTarget = new Map<string, OUGpoOverview>();

    for (const [gpoGuid, assignments] of assignmentsByGpo.entries()) {
      const gpoName = nameByGuid.get(normalizeGuid(gpoGuid)) || gpoGuid;

      for (const assignment of assignments) {
        let bucket = byTarget.get(assignment.targetDN);
        if (!bucket) {
          bucket = {
            targetDN: assignment.targetDN,
            targetName: assignment.targetName,
            targetType: assignment.targetType,
            links: [],
          };
          byTarget.set(assignment.targetDN, bucket);
        }
        bucket.links.push({
          gpoId: gpoGuid,
          gpoName,
          enabled: assignment.enabled,
          enforced: assignment.enforced,
          order: assignment.order,
        });
      }
    }

    const data: OUGpoOverview[] = Array.from(byTarget.values());

    // Sort: domains first, then OUs by name; within each OU, links by order.
    data.sort((a, b) => {
      if (a.targetType !== b.targetType) {
        if (a.targetType === 'domain') return -1;
        if (b.targetType === 'domain') return 1;
      }
      return a.targetName.localeCompare(b.targetName);
    });
    for (const entry of data) {
      entry.links.sort((a, b) => a.order - b.order);
    }

    return NextResponse.json({ success: true, data });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: getSafeErrorMessage(error, 'GPO overview') },
      { status: 500 }
    );
  }
});
