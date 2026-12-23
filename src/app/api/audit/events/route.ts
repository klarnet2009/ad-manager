import { NextRequest, NextResponse } from 'next/server';
import { fetchSecurityEventsFromAllDCs, eventToAuditLog } from '@/lib/services/winrm-events.service';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { getCurrentUser, hasPermission, unauthorizedResponse, forbiddenResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { auditEventsQuerySchema } from '@/lib/utils/input-validator';

/**
 * GET /api/audit/events
 * Fetch Security Event Logs from Domain Controllers via WinRM.
 *
 * WinRM is opt-in (ENABLE_WINRM=true). Without PowerShell (as on Alpine) the
 * underlying service refuses to load, and this route reports that instead of
 * failing with a 500.
 *
 * Requires a session with audit permission; `hours` is validated.
 */
export const GET = withRequestContext(async (request: NextRequest) => {
    const user = await getCurrentUser(request);
    if (!user) return unauthorizedResponse();
    if (!hasPermission(user, 'canViewAuditLogs')) {
        return forbiddenResponse('You do not have permission to view audit events');
    }

    if (process.env.ENABLE_WINRM !== 'true') {
        return NextResponse.json({
            error: 'WinRM event collection is disabled on this server',
            hint: 'Ask the operator to set ENABLE_WINRM=true and provide DC_NAMES.',
        }, { status: 503 });
    }

    let hours: number;
    try {
        const { searchParams } = new URL(request.url);
        const parsed = auditEventsQuerySchema.parse({
            hours: searchParams.get('hours') ?? undefined,
        });
        hours = parsed.hours;
    } catch (err: any) {
        return NextResponse.json(
            { error: err?.issues?.[0]?.message || 'Invalid query' },
            { status: 400 }
        );
    }

    try {
        // Get DC names from environment
        const dcNames = process.env.DC_NAMES?.split(',').map(s => s.trim()).filter(Boolean) || [];

        if (dcNames.length === 0) {
            return NextResponse.json({
                error: 'No Domain Controllers configured. Set DC_NAMES environment variable.',
                example: 'DC_NAMES=dc1.domain.com,dc2.domain.com',
            }, { status: 400 });
        }

        console.log(`[Audit Events] Fetching from DCs: ${dcNames.join(', ')}`);

        // Fetch events from all DCs
        const { events, failedDcs } = await fetchSecurityEventsFromAllDCs(dcNames, hours);

        // Convert to audit log format
        const auditLogs = events.map(eventToAuditLog);

        return NextResponse.json({
            items: auditLogs,
            total: auditLogs.length,
            dcCount: dcNames.length,
            failedDcCount: failedDcs.length,
            hoursBack: hours,
        });
    } catch (error: any) {
        // Don't leak raw spawn errors / DC hostnames to clients.
        console.error('[Audit Events] Error:', error);
        return NextResponse.json({
            error: getSafeErrorMessage(error, 'Audit events'),
            hint: 'Make sure WinRM is enabled on DCs and the service account has permissions to read Security Event Log',
        }, { status: 500 });
    }
});
