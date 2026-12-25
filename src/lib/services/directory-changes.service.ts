/**
 * Changes that AD Manager did not make, for the audit page: what AD itself knows
 * about changed objects, or the Security events of the domain controllers when
 * WinRM is on. Rows have the shape of the app's own audit entries.
 */

import type { Entry } from 'ldapts';
import { getCachedList, getLDAPConfig, withLdap } from '../ldap';
import { auditedDnsBetween } from '../db/sqlite';
import { parseAdTime } from '../utils/ad-time';
import { rdnValue } from '../utils/dn-helpers';
import { dnTimeline, type AuditLogEntry } from './audit.service';
import { dnKey } from './object-history';
import { eventToAuditLog, fetchSecurityEventsFromAllDCs } from './winrm-events.service';

/** AD returns this many changed objects at most. */
const SCAN_LIMIT = 500;

/**
 * An app event this close to a change in AD is that change. The clocks of this
 * server and the domain controller may differ a little.
 */
const SAME_CHANGE_MS = 10_000;

/** `failed`: some or all of these changes could not be read. `limited`: there are more than AD returned. */
export type ScanResult = 'complete' | 'limited' | 'failed';

export interface DirectoryChanges {
  rows: AuditLogEntry[];
  scan: ScanResult;
}

/** WinRM was asked for, but it is off or did not answer. The message is for the client. */
export class EventSourceError extends Error {
  constructor(message: string, readonly hint: string) {
    super(message);
    this.name = 'EventSourceError';
  }
}

const first = (value: unknown): string => String((Array.isArray(value) ? value[0] : value) ?? '');

/** YYYYMMDDHHMMSS.0Z */
const generalizedTime = (date: Date): string => `${date.toISOString().replace(/\D/g, '').slice(0, 14)}.0Z`;

function objectTypeOf(entry: Entry): 'user' | 'group' | 'computer' | 'ou' | 'system' {
  const classes = [entry.objectClass ?? []].flat().map(String);
  // A computer has the class user too.
  if (classes.includes('computer')) return 'computer';
  if (classes.includes('user')) return 'user';
  if (classes.includes('group')) return 'group';
  return classes.includes('organizationalUnit') ? 'ou' : 'system';
}

function toAuditEntry(entry: Entry): AuditLogEntry | null {
  const changed = parseAdTime(first(entry.whenChanged));
  if (!changed) return null;
  const created = parseAdTime(first(entry.whenCreated));
  const isCreated = !!created && Math.abs(changed.getTime() - created.getTime()) < 5000;
  const type = objectTypeOf(entry);
  return {
    id: `ad-${first(entry.uSNChanged) || `${changed.getTime()}-${entry.dn}`}`,
    timestamp: changed.toISOString(),
    action: `${type}_${isCreated ? 'created' : 'modified'}` as AuditLogEntry['action'],
    objectType: type,
    objectDn: entry.dn,
    objectName: first(entry.displayName) || first(entry.cn) || first(entry.sAMAccountName) || rdnValue(entry.dn) || 'Unknown Object',
    performedBy: 'Active Directory',
    severity: 'info',
    success: true,
    details: first(entry.description) || (isCreated ? `New ${type} object created` : 'Object updated in Active Directory'),
  };
}

/** Tells for each change of one list whether the app's own log already describes it, with the person who made it. */
function ownChangeCheck(): (change: AuditLogEntry) => boolean {
  const timeline = dnTimeline();
  const keysByEvent = new Map<string, string[]>();
  // An event has the DN of that time, but AD gives the DN of now, which changes with every OU above the object.
  const keysOf = ({ dn, ...event }: ReturnType<typeof auditedDnsBetween>[number]): string[] => {
    const id = `${event.id} ${dn}`;
    let keys = keysByEvent.get(id);
    if (!keys) {
      keys = [dn, timeline.currentDn(dn, event)].filter((name) => name !== null).map(dnKey);
      keysByEvent.set(id, keys);
    }
    return keys;
  };
  return ({ timestamp, objectDn }) => {
    // A WinRM event can come without a DN.
    if (!objectDn) return false;
    const at = Date.parse(timestamp);
    const key = dnKey(objectDn);
    return auditedDnsBetween(new Date(at - SAME_CHANGE_MS).toISOString(), new Date(at + SAME_CHANGE_MS).toISOString())
      .some((logged) => keysOf(logged).includes(key));
  };
}

async function scanDirectory(from: Date, to?: Date): Promise<DirectoryChanges> {
  const until = to ? `(whenChanged<=${generalizedTime(to)})` : '';
  const filter = `(&(whenChanged>=${generalizedTime(from)})${until})`;
  try {
    // This walks the whole subtree, and AD does not serve it from an index, so it
    // is slow on a large directory. The shared short-TTL cache lets concurrent
    // page loads share one scan, and a tight deadline keeps it within the
    // request's time budget. Without seconds, the pages of one list share it too.
    const entries = await getCachedList(`audit:changes:${filter.replace(/\d\d\.0Z/g, '')}`, () =>
      withLdap(async (client) => {
        const { searchEntries } = await client.search(getLDAPConfig().searchBase, {
          filter,
          scope: 'sub',
          attributes: ['cn', 'sAMAccountName', 'objectClass', 'whenCreated', 'whenChanged', 'displayName', 'uSNChanged', 'description'],
          sizeLimit: SCAN_LIMIT,
        });
        return searchEntries;
      }, { idempotent: true, totalDeadlineMs: 10_000 }),
    );
    const isOwnChange = ownChangeCheck();
    return {
      rows: entries.map(toAuditEntry).filter((row): row is AuditLogEntry => row !== null && !isOwnChange(row)),
      // More rows than the limit mean that this server does not apply it, so nothing was cut.
      scan: entries.length === SCAN_LIMIT ? 'limited' : 'complete',
    };
  } catch (error) {
    // The scan only adds to the app's own log, which must stay readable when AD is slow or down.
    console.error('[Audit] LDAP change-scan unavailable, serving local audit log only:', error instanceof Error ? error.message : error);
    return { rows: [], scan: 'failed' };
  }
}

/**
 * Changes between two times. `auto` reads the Security events when WinRM is on
 * (ENABLE_WINRM, DC_NAMES) and asks AD itself when there are none.
 */
export async function readDirectoryChanges(
  source: 'auto' | 'winrm' | 'ldap',
  from: Date,
  to?: Date
): Promise<DirectoryChanges> {
  const winrmEnabled = process.env.ENABLE_WINRM === 'true';
  const dcNames = process.env.DC_NAMES?.split(',').map((name) => name.trim()).filter(Boolean) ?? [];
  if (source === 'winrm' && !winrmEnabled) {
    throw new EventSourceError(
      'WinRM event collection is disabled on this server',
      'Ask the operator to set ENABLE_WINRM=true and provide DC_NAMES.'
    );
  }

  let eventsFailed = false;
  if (winrmEnabled && source !== 'ldap' && dcNames.length > 0) {
    try {
      const hours = Math.max(1, Math.ceil((Date.now() - from.getTime()) / 3_600_000));
      const { events, failedDcs } = await fetchSecurityEventsFromAllDCs(dcNames, hours);
      eventsFailed = failedDcs.length > 0;
      const isOwnChange = ownChangeCheck();
      const rows = events
        .map((event) => eventToAuditLog(event))
        .map((entry) => ({ ...entry, id: `winrm-${entry.id}` }) as AuditLogEntry)
        .filter((entry) => {
          const at = Date.parse(entry.timestamp);
          return at >= from.getTime() && (!to || at <= to.getTime()) && !isOwnChange(entry);
        });
      if (rows.length > 0) return { rows, scan: eventsFailed ? 'failed' : 'complete' };
    } catch (error) {
      // The reason can name domain controllers and paths, so it stays in the log.
      console.error('[Audit] WinRM failed:', error instanceof Error ? error.message : error);
      if (source === 'winrm') {
        throw new EventSourceError('Audit source unavailable', 'WinRM event collection is currently unavailable.');
      }
      eventsFailed = true;
    }
  }

  const changes = await scanDirectory(from, to);
  return eventsFailed ? { ...changes, scan: 'failed' } : changes;
}
