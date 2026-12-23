import { NextRequest, NextResponse } from 'next/server';
import { withLdap, getLDAPConfig, getCachedList } from '@/lib/ldap';
import { getAuditLogs } from '@/lib/services/audit.service';
import { fetchSecurityEventsFromAllDCs, eventToAuditLog } from '@/lib/services/winrm-events.service';
import { getCurrentUser, hasPermission, unauthorizedResponse, forbiddenResponse } from '@/lib/utils/rbac';
import { withRequestContext } from '@/lib/utils/request-context';
import { auditQuerySchema } from '@/lib/utils/input-validator';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';

/**
 * Parse AD GeneralizedTime format (YYYYMMDDHHMMSS.0Z)
 */
function parseADTime(adTime: any): Date {
    if (!adTime) return new Date(0);
    if (adTime instanceof Date) return adTime;

    const str = String(adTime);

    // Standard AD format: 20240523123456.0Z
    if (str.length >= 14 && /^\d{14}/.test(str)) {
        try {
            const year = parseInt(str.substring(0, 4));
            const month = parseInt(str.substring(4, 6)) - 1;
            const day = parseInt(str.substring(6, 8));
            const hour = parseInt(str.substring(8, 10));
            const minute = parseInt(str.substring(10, 12));
            const second = parseInt(str.substring(12, 14));

            const date = new Date(Date.UTC(year, month, day, hour, minute, second));
            if (!isNaN(date.getTime())) return date;
        } catch (e) {
            console.error('[Audit] Error parsing AD time string:', str, e);
        }
    }

    // Fallback
    const fallback = new Date(str);
    return isNaN(fallback.getTime()) ? new Date(0) : fallback;
}

/**
 * Ensure attribute value is a single string
 */
function ensureString(val: any): string {
    if (Array.isArray(val)) return String(val[0] || '');
    return String(val || '');
}

function newestFirst<T extends { timestamp: string }>(entries: T[]): T[] {
    return entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

export const GET = withRequestContext(async (request: NextRequest) => {
    // The audit log needs a session with audit permission.
    const user = await getCurrentUser(request);
    if (!user) return unauthorizedResponse();
    if (!hasPermission(user, 'canViewAuditLogs')) {
        return forbiddenResponse('You do not have permission to view audit logs');
    }

    let days: number;
    let source: 'auto' | 'winrm' | 'ldap';
    try {
        const { searchParams } = new URL(request.url);
        const parsed = auditQuerySchema.parse({
            days: searchParams.get('days') ?? undefined,
            source: searchParams.get('source') ?? undefined,
        });
        days = parsed.days;
        source = parsed.source;
    } catch (err: any) {
        return NextResponse.json(
            { error: err?.issues?.[0]?.message || 'Invalid audit query' },
            { status: 400 }
        );
    }

    try {
        // The app's own log is the source of truth: it knows who did what, and
        // it holds sign-ins, deletions and failures. Directory changes are added
        // as separate rows, because AD does not record who made them.
        const since = new Date();
        since.setDate(since.getDate() - days);
        // shortcut: only the newest 5000 rows, page this route when a period holds more.
        const { items: appLogs } = await getAuditLogs({ startDate: since }, 1, 5000);

        // The body stays a plain array for existing clients, so a failed scan is told in a header.
        let scanFailed = false;
        const respond = (directoryRows: { timestamp: string }[]) =>
            NextResponse.json(
                newestFirst([...appLogs, ...directoryRows]),
                scanFailed ? { headers: { 'X-Directory-Scan': 'failed' } } : undefined,
            );

        // WinRM is opt-in (ENABLE_WINRM=true) and lazy-loads
        // node-powershell. On Alpine / any host without pwsh, leaving the flag
        // off prevents the audit endpoint from 500-ing on every request.
        const winrmEnabled = process.env.ENABLE_WINRM === 'true';
        const dcNames = process.env.DC_NAMES?.split(',').map(s => s.trim()).filter(Boolean) || [];

        if (winrmEnabled && (source === 'winrm' || source === 'auto') && dcNames.length > 0) {
            try {
                console.log('[Audit] Fetching events via WinRM from:', dcNames);
                const { events, failedDcs } = await fetchSecurityEventsFromAllDCs(dcNames, days * 24);
                scanFailed = failedDcs.length > 0;
                const entries = events.map((event) => {
                    const entry = eventToAuditLog(event);
                    return { ...entry, id: `winrm-${entry.id}` };
                });
                console.log(`[Audit] Got ${entries.length} events from WinRM`);

                if (entries.length > 0) {
                    return respond(entries);
                }
            } catch (winrmError: any) {
                // Don't leak DC hostnames / spawn paths to the client.
                console.error('[Audit] WinRM failed:', winrmError?.message);
                if (source === 'winrm') {
                    return NextResponse.json({
                        error: 'Audit source unavailable',
                        hint: 'WinRM event collection is currently unavailable.',
                    }, { status: 503 });
                }
                // Fall through to LDAP
                scanFailed = true;
            }
        } else if (!winrmEnabled && source === 'winrm') {
            // Explicit winrm request, but flag is off — be honest about it.
            return NextResponse.json({
                error: 'WinRM event collection is disabled on this server',
                hint: 'Ask the operator to set ENABLE_WINRM=true and provide DC_NAMES.',
            }, { status: 503 });
        }

        console.log(`[Audit] Getting connection...`);
        console.log(`[Audit] Searching LDAP for changes...`);
        const config = getLDAPConfig();

        // Format: YYYYMMDDHHMMSS.0Z
        const timestamp = since.toISOString()
            .replace(/-/g, '')
            .replace(/:/g, '')
            .replace(/T/g, '')
            .split('.')[0] + '.0Z';

        const filter = `(|(whenCreated>=${timestamp})(whenChanged>=${timestamp}))`;

        let result;
        try {
            // This `whenChanged>=` range scan walks the whole subtree
            // (`scope: 'sub'` from the base DN). AD does not serve it from an index,
            // so it is slow on a large directory. The shared short-TTL cache lets
            // concurrent page loads share one scan, and a tight per-call deadline
            // keeps it within the request's time budget.
            result = await getCachedList(
                `audit:changes:${days}`,
                () => withLdap(async (client) => {
                    return client.search(config.searchBase, {
                        filter,
                        scope: 'sub',
                        attributes: [
                            'dn',
                            'cn',
                            'sAMAccountName',
                            'objectClass',
                            'whenCreated',
                            'whenChanged',
                            'displayName',
                            'uSNChanged',
                            'description'
                        ],
                        sizeLimit: 500
                    });
                }, { idempotent: true, totalDeadlineMs: 10_000 }),
            );
        } catch (err: any) {
            // The LDAP change-scan is best-effort enrichment on top
            // of the app's own audit log. When AD is slow or unreachable, serve
            // the local SQLite audit log (already loaded above) instead of
            // 500-ing / hanging the whole page — the audit view stays usable.
            console.error('[Audit] LDAP change-scan unavailable, serving local audit log only:', err?.message || err);
            scanFailed = true;
            return respond([]);
        }

        console.log(`[Audit] Search returned ${result.searchEntries.length} entries`);

        const entries = result.searchEntries.map((entry: any) => {
            try {
                const whenCreated = parseADTime(entry.whenCreated || entry.whencreated);
                const whenChanged = parseADTime(entry.whenChanged || entry.whenchanged);

                const isCreated = Math.abs(whenChanged.getTime() - whenCreated.getTime()) < 5000;
                const dn = ensureString(entry.dn);
                const objectClassArr = Array.isArray(entry.objectClass)
                    ? entry.objectClass
                    : (entry.objectClass ? [entry.objectClass] : []);

                let type: 'user' | 'group' | 'computer' | 'ou' | 'system' = 'system';
                if (objectClassArr.includes('computer')) {
                    type = 'computer';
                } else if (objectClassArr.includes('user')) {
                    type = 'user';
                } else if (objectClassArr.includes('group')) {
                    type = 'group';
                } else if (objectClassArr.includes('organizationalUnit')) {
                    type = 'ou';
                }

                const action = isCreated ? `${type}_created` : `${type}_modified`;

                let objectName = ensureString(entry.displayName || entry.cn || entry.sAMAccountName);
                if (!objectName && dn) {
                    try {
                        objectName = dn.split(',')[0].split('=')[1];
                    } catch {
                        objectName = dn;
                    }
                }
                if (!objectName) objectName = 'Unknown Object';

                return {
                    id: `ad-${ensureString(entry.uSNChanged) || `${whenChanged.getTime()}-${dn}`}`,
                    timestamp: whenChanged.toISOString(),
                    action,
                    objectType: type,
                    objectDn: dn,
                    objectName,
                    performedBy: 'Active Directory',
                    severity: 'info',
                    success: true,
                    details: ensureString(entry.description) || (isCreated ? `New ${type} object created` : `Object updated in Active Directory`),
                };
            } catch (mapErr: any) {
                console.error('[Audit] Error mapping entry:', entry.dn, mapErr);
                return null;
            }
        }).filter((e): e is any => e !== null && !isNaN(new Date(e.timestamp).getTime()));

        return respond(entries);
    } catch (error: any) {
        console.error('[Audit] Global API error:', error);
        // Never return raw .message / .stack: log server-side,
        // return a generic safe message to the client.
        return NextResponse.json(
            { error: getSafeErrorMessage(error, 'Audit') },
            { status: 500 }
        );
    }
});

