import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getAllGPOs, getAssignmentsByGpo } from '@/lib/services';
import type { GPOAssignment } from '@/lib/services';
import { GPOFlags } from '@/lib/types/gpo';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';

function normalizeGuid(value: string): string {
  return value.replace(/[{}]/g, '').toLowerCase();
}

const STATUS_MAP: Record<number, string> = {
  [GPOFlags.AllEnabled]: 'All Enabled',
  [GPOFlags.UserDisabled]: 'User Disabled',
  [GPOFlags.ComputerDisabled]: 'Computer Disabled',
  [GPOFlags.AllDisabled]: 'All Disabled',
};

function toISO(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value as string);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toFrontendGPO(gpo: any, assignments: GPOAssignment[] | null) {
  return {
    id: gpo.id,
    name: gpo.displayName || gpo.cn,
    distinguishedName: gpo.dn,
    description: gpo.description || '',
    status: STATUS_MAP[gpo.flags] ?? 'All Enabled',
    version: gpo.version,
    created: toISO(gpo.createdAt),
    modified: toISO(gpo.modifiedAt),
    domain: gpo.domain,
    owner: '',
    gpoLinks: assignments,
  };
}

export const GET = withRequestContext(async (request: NextRequest) => {
  // Require authentication: group-policy listings expose
  // organizational structure.
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  try {
    // Fetch the GPOs and the whole forest's link map concurrently.
    // getAssignmentsByGpo() runs ONE cached (gPLink=*) sweep for every policy.
    // If the sweep fails (e.g. slow directory) the list still renders, with null links: unknown, not "none".
    const [gpos, assignmentsByGpo] = await Promise.all([
      getAllGPOs(),
      getAssignmentsByGpo().catch((err) => {
        console.error('List GPOs: link sweep failed, returning links as unknown:', err);
        return null;
      }),
    ]);
    const items = gpos.map((gpo) =>
      toFrontendGPO(gpo, assignmentsByGpo && (assignmentsByGpo.get(normalizeGuid(gpo.id)) ?? [])),
    );
    return NextResponse.json({ success: true, items, total: items.length });
  } catch (error) {
    console.error('List GPOs error:', error);
    return NextResponse.json(
      { success: false, error: getSafeErrorMessage(error, 'List GPOs') },
      { status: 500 }
    );
  }
});

export const POST = withCSRFValidation(async (request: NextRequest) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canManageGroupPolicies')) {
    return forbiddenResponse('You do not have permission to manage group policies');
  }

  // A usable policy also needs its SYSVOL folder and permissions, which LDAP cannot create.
  return NextResponse.json(
    { error: 'Creating a policy is not supported here. Use the Group Policy Management Console (gpmc.msc).' },
    { status: 501 }
  );
});
