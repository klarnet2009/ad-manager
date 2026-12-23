import { NextRequest, NextResponse } from 'next/server';
import { getUser, cloneGroupMembership } from '@/lib/services';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { getCurrentUser, hasAllPermissions, unauthorizedResponse, forbiddenResponse } from '@/lib/utils/rbac';
import { cloneGroupsBodySchema } from '@/lib/utils/input-validator';
import { getClientIP } from '@/lib/utils/request';
import { assertMayModify, errorResponse, parseBody, resolveTarget } from '../../../_lib/directory-write';

export const POST = withCSRFValidation(async (
    request: NextRequest,
    context: { params: Promise<{ id: string }> }
) => {
    const currentUser = await getCurrentUser(request);
    if (!currentUser) return unauthorizedResponse();
    // Cloning is a group membership change, so it needs the same permission as
    // the other membership routes.
    if (!hasAllPermissions(currentUser, ['canEditUsers', 'canManageSecurityGroups'])) {
        return forbiddenResponse('You do not have permission to modify group membership');
    }

    try {
        const { sourceUserSamAccountName } = await parseBody(request, cloneGroupsBodySchema);
        const source = await resolveTarget('user', sourceUserSamAccountName);
        const target = await resolveTarget('user', (await context.params).id);

        const logClone = (details: string, errorMessage?: string) =>
            logAuditEvent('groups_cloned', 'user', target.name, auditActor(currentUser), {
                objectDn: target.dn,
                performedByDn: currentUser.dn,
                relatedDn: source.dn,
                details,
                ipAddress: getClientIP(request),
                success: errorMessage === undefined,
                errorMessage,
            });

        try {
            const { memberOf } = await getUser(source.dn);
            await assertMayModify(currentUser, source.dn, target.dn, ...(memberOf ?? []));
            const result = await cloneGroupMembership(source.dn, target.dn);

            const list = (dns: string[]) => (dns.length > 0 ? ` (${dns.join('; ')})` : '');
            const failed = result.failed.map((group) => group.dn);
            // Each membership is its own event too, so that the history of a group and a filter for "added" find it.
            for (const groupDn of result.added) {
                await logAuditEvent('group_member_added', 'user', target.name, auditActor(currentUser), {
                    objectDn: target.dn,
                    performedByDn: currentUser.dn,
                    relatedDn: groupDn,
                    details: `Added user to group: ${groupDn}`,
                    ipAddress: getClientIP(request),
                });
            }
            await logClone(
                `Cloned ${result.added.length} groups from ${source.name} (${source.samAccountName})${list(result.added)}. ` +
                    `Skipped: ${result.skipped.length}. Failed: ${failed.length}${list(failed)}.`,
                failed.length > 0 ? result.failed.map((group) => `${group.dn}: ${group.error}`).join('; ') : undefined
            );
            return NextResponse.json(result);
        } catch (error) {
            await logClone(
                `Failed to clone group membership from ${source.name}`,
                error instanceof Error ? error.message : String(error)
            );
            throw error;
        }
    } catch (error) {
        return errorResponse(error, 'Clone groups');
    }
});
