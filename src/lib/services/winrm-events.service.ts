/**
 * Windows Event Log Service
 * Collects Security Event Logs from Domain Controllers via WinRM/PowerShell.
 *
 * The Alpine Docker image has no `pwsh`/`powershell.exe`, so `node-powershell`
 * is imported lazily, only when WinRM is enabled. The DC name is checked before
 * it is put into the PowerShell script, and each per-DC call has a timeout. The
 * audit API gates calls on `ENABLE_WINRM=true`; this service additionally
 * fails fast with a clear message if asked to run with the flag off.
 */

const WINRM_ENABLED = process.env.ENABLE_WINRM === 'true';

const WINRM_PER_DC_TIMEOUT_MS = (() => {
  const raw = process.env.WINRM_TIMEOUT_MS;
  if (!raw) return 30_000;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 30_000;
})();

// DCs come from operator-controlled env (DC_NAMES) and end up inside a
// PowerShell script literal. Accept only hostnames / FQDNs / IPv4 dotted quads.
const SAFE_DC_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9.\-]{0,253}$/;

function assertSafeDcName(dcName: string): void {
  if (!SAFE_DC_NAME_RE.test(dcName)) {
    throw new Error(`Refusing to invoke WinRM against suspicious DC name: ${JSON.stringify(dcName)}`);
  }
}

function assertWinrmEnabled(): void {
  if (!WINRM_ENABLED) {
    throw new Error('WinRM event collection is disabled. Set ENABLE_WINRM=true on the server to enable.');
  }
}

// Dynamic-import wrapper. Resolved lazily so the module load itself never
// touches `node-powershell` on hosts that don't have it installed.
async function loadPowerShell() {
  const mod = await import('node-powershell');
  return mod.PowerShell;
}

export interface SecurityEventData {
    eventId: number;
    timeCreated: string;
    dcName: string;
    subjectUserName: string;
    subjectDomainName: string;
    targetUserName?: string;
    targetDomainName?: string;
    objectDN?: string;
    objectClass?: string;
    attributeName?: string;
    attributeValue?: string;
    action: string;
}

// Event ID to action mapping
const EVENT_ACTIONS: Record<number, string> = {
    // User Management
    4720: 'user_created',
    4722: 'user_enabled',
    4723: 'password_change_attempt',
    4724: 'password_reset',
    4725: 'user_disabled',
    4726: 'user_deleted',
    4738: 'user_modified',

    // Group Management
    4727: 'group_created',
    4728: 'group_member_added',
    4729: 'group_member_removed',
    4730: 'group_deleted',
    4731: 'local_group_created',
    4732: 'local_group_member_added',
    4733: 'local_group_member_removed',
    4734: 'local_group_deleted',
    4735: 'local_group_modified',
    4737: 'group_modified',

    // Computer Management
    4741: 'computer_created',
    4742: 'computer_modified',
    4743: 'computer_deleted',

    // Directory Service Changes (requires Advanced Audit)
    5136: 'ds_object_modified',
    5137: 'ds_object_created',
    5138: 'ds_object_undeleted',
    5139: 'ds_object_moved',
};

// Get all event IDs we're interested in
const SECURITY_EVENT_IDS = Object.keys(EVENT_ACTIONS).join(',');

/**
 * Fetch security events from a Domain Controller
 */
export async function fetchSecurityEvents(
    dcName: string,
    hours: number = 24
): Promise<SecurityEventData[]> {
    assertWinrmEnabled();
    assertSafeDcName(dcName);

    const PowerShell = await loadPowerShell();
    const ps = new PowerShell({
        executableOptions: {
            '-ExecutionPolicy': 'Bypass',
            '-NoProfile': true,
        },
    });

    try {
        const script = `
      $ErrorActionPreference = 'SilentlyContinue'
      
      $events = Invoke-Command -ComputerName '${dcName}' -ScriptBlock {
        param($Hours, $EventIds)
        
        $startTime = (Get-Date).AddHours(-$Hours)
        $idArray = $EventIds -split ',' | ForEach-Object { [int]$_ }
        
        Get-WinEvent -FilterHashtable @{
          LogName = 'Security'
          ID = $idArray
          StartTime = $startTime
        } -MaxEvents 500 -ErrorAction SilentlyContinue | ForEach-Object {
          $xml = [xml]$_.ToXml()
          $data = @{}
          $xml.Event.EventData.Data | ForEach-Object { 
            if ($_.Name) { $data[$_.Name] = $_.'#text' }
          }
          
          [PSCustomObject]@{
            EventId = $_.Id
            TimeCreated = $_.TimeCreated.ToString('o')
            Computer = $_.MachineName
            SubjectUserName = $data['SubjectUserName']
            SubjectDomainName = $data['SubjectDomainName']
            TargetUserName = $data['TargetUserName']
            TargetDomainName = $data['TargetDomainName']
            ObjectDN = $data['ObjectDN']
            ObjectClass = $data['ObjectClass']
            AttributeLDAPDisplayName = $data['AttributeLDAPDisplayName']
            AttributeValue = $data['AttributeValue']
          }
        }
      } -ArgumentList ${hours}, '${SECURITY_EVENT_IDS}' -ErrorVariable failures
      
      if ($events) {
        $events | ConvertTo-Json -Depth 5 -Compress
      } elseif ($failures) {
        "Failed: $($failures[0])"
      } else {
        '[]'
      }
    `;

        // Bound the PowerShell invocation so a hung WinRM call can't
        // park the Next.js request indefinitely and trip the reverse proxy.
        const result = await Promise.race([
            ps.invoke(script),
            new Promise<never>((_, reject) =>
                setTimeout(
                    () => reject(new Error(`WinRM query timed out against ${dcName} after ${WINRM_PER_DC_TIMEOUT_MS}ms`)),
                    WINRM_PER_DC_TIMEOUT_MS,
                ),
            ),
        ]);
        const output =
            (typeof result === 'object' && result !== null && 'raw' in result
                ? String((result as { raw?: unknown }).raw ?? '').trim()
                : '') || '[]';

        // Parse JSON, handling both single object and array
        let parsed: Record<string, unknown>[];
        try {
            const json = JSON.parse(output);
            parsed = Array.isArray(json) ? json : [json];
        } catch {
            throw new Error(`No event list in the output: ${output.slice(0, 500)}`);
        }

        // Map to our format
        return parsed.map((event: any) => ({
            eventId: event.EventId,
            timeCreated: event.TimeCreated,
            dcName: event.Computer || dcName,
            subjectUserName: event.SubjectUserName || 'Unknown',
            subjectDomainName: event.SubjectDomainName || '',
            targetUserName: event.TargetUserName,
            targetDomainName: event.TargetDomainName,
            objectDN: event.ObjectDN,
            objectClass: event.ObjectClass,
            attributeName: event.AttributeLDAPDisplayName,
            attributeValue: event.AttributeValue,
            action: EVENT_ACTIONS[event.EventId] || 'unknown',
        }));
    } catch (error) {
        console.error(`[WinRM] Error fetching events from ${dcName}:`, error);
        throw error;
    } finally {
        await ps.dispose();
    }
}

/**
 * Fetch events from multiple DCs and merge.
 *
 * All DCs are queried in parallel to keep latency low, with
 * Promise.allSettled so one bad DC doesn't fail the whole call. The DCs that
 * could not be read are named in `failedDcs`; when none could, this throws.
 */
export async function fetchSecurityEventsFromAllDCs(
    dcNames: string[],
    hours: number = 24
): Promise<{ events: SecurityEventData[]; failedDcs: string[] }> {
    assertWinrmEnabled();

    const settled = await Promise.allSettled(
        dcNames.map(async (dc) => {
            console.log(`[WinRM] Fetching events from ${dc}...`);
            const events = await fetchSecurityEvents(dc, hours);
            console.log(`[WinRM] Got ${events.length} events from ${dc}`);
            return events;
        }),
    );

    const allEvents: SecurityEventData[] = [];
    const failedDcs: string[] = [];
    settled.forEach((r, i) => {
        if (r.status === 'fulfilled') {
            allEvents.push(...r.value);
        } else {
            failedDcs.push(dcNames[i]);
            console.error(`[WinRM] Failed to fetch from ${dcNames[i]}:`, r.reason);
        }
    });
    if (failedDcs.length > 0 && failedDcs.length === dcNames.length) {
        throw new Error('No domain controller returned its events');
    }

    // Sort by time descending
    allEvents.sort((a, b) =>
        new Date(b.timeCreated).getTime() - new Date(a.timeCreated).getTime()
    );

    return { events: allEvents, failedDcs };
}

/**
 * Convert security event to audit log format
 */
export function eventToAuditLog(event: SecurityEventData) {
    // Determine object name
    let objectName = event.targetUserName || '';
    if (event.objectDN) {
        const match = event.objectDN.match(/^CN=([^,]+)/i);
        objectName = match ? match[1] : event.objectDN;
    }

    // Determine object type
    let objectType: 'user' | 'group' | 'computer' | 'ou' | 'system' = 'system';
    const action = event.action;
    if (action.startsWith('user_') || action.includes('password')) {
        objectType = 'user';
    } else if (action.startsWith('group_') || action.startsWith('local_group_')) {
        objectType = 'group';
    } else if (action.startsWith('computer_')) {
        objectType = 'computer';
    } else if (action.startsWith('ds_')) {
        // DS events - try to determine from objectClass
        if (event.objectClass?.includes('computer')) {
            objectType = 'computer';
        } else if (event.objectClass?.includes('group')) {
            objectType = 'group';
        } else if (event.objectClass?.includes('user')) {
            objectType = 'user';
        } else if (event.objectClass?.includes('organizationalUnit')) {
            objectType = 'ou';
        }
    }

    const performer = event.subjectDomainName
        ? `${event.subjectDomainName}\\${event.subjectUserName}`
        : event.subjectUserName;

    return {
        id: `evt-${event.eventId}-${new Date(event.timeCreated).getTime()}`,
        timestamp: event.timeCreated,
        action: event.action,
        objectType,
        objectDn: event.objectDN || '',
        objectName: objectName || 'Unknown',
        performedBy: performer,
        severity: action.includes('deleted') ? 'warning' : 'info',
        success: true,
        details: event.attributeName
            ? `Changed ${event.attributeName}`
            : `Event ${event.eventId} on ${event.dcName}`,
    };
}
