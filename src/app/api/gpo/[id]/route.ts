import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, hasPermission, forbiddenResponse, unauthorizedResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { getGPOById, updateGPO, getGPOAssignments } from '@/lib/services';
import { auditActor } from '@/lib/services/audit.service';
import { GPOFlags } from '@/lib/types/gpo';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { gpoUpdateBodySchema } from '@/lib/utils/input-validator';
import { audited, decodeId, errorCode, errorText, parseBody, readBack, readErrorResponse } from '../../_lib/directory-write';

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

async function toFrontendGPO(gpo: any) {
  // null means unknown: the policy itself was read, so it is still worth showing.
  const gpoLinks = await getGPOAssignments(gpo.id).catch((err) => {
    console.error('Get GPO: link search failed, returning links as unknown:', err);
    return null;
  });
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
    sysvolPath: gpo.path || '',
    machineSettings: gpo.machineSettings ?? [],
    userSettings: gpo.userSettings ?? [],
    settingsCategories: gpo.settingsCategories ?? [],
    gpoLinks,
  };
}

export const GET = withRequestContext(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const user = await getCurrentUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const { id } = await context.params;
    const gpo = await getGPOById(decodeId(id));
    return NextResponse.json(await toFrontendGPO(gpo));
  } catch (error) {
    return readErrorResponse(error, 'Get GPO');
  }
});

export const PUT = withCSRFValidation(async (
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canManageGroupPolicies')) {
    return forbiddenResponse('You do not have permission to manage group policies');
  }

  try {
    const parsed = await parseBody(request, gpoUpdateBodySchema);
    const id = decodeId((await context.params).id);
    await audited(
      request,
      currentUser,
      {
        action: 'gpo_modified',
        objectType: 'gpo',
        objectName: id,
        details: `Updated: ${Object.keys(parsed).join(', ')}`,
        failureOnly: true,
      },
      () => updateGPO(id, parsed, auditActor(currentUser))
    );
    const updated = await readBack('The policy', async () => toFrontendGPO(await getGPOById(id)));
    return NextResponse.json({ success: true, ...updated });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: errorText(error, 'Update GPO'), code: errorCode(error) },
      { status: 400 }
    );
  }
});

export const DELETE = withCSRFValidation(async (request: NextRequest) => {
  const currentUser = await getCurrentUser(request);
  if (!currentUser) return unauthorizedResponse();
  if (!hasPermission(currentUser, 'canManageGroupPolicies')) {
    return forbiddenResponse('You do not have permission to manage group policies');
  }

  // Deleting only the LDAP object leaves the SYSVOL folder and links behind.
  return NextResponse.json(
    { error: 'Deleting a policy is not supported here. Use the Group Policy Management Console (gpmc.msc).' },
    { status: 501 }
  );
});
