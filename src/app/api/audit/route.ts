import { NextRequest, NextResponse } from 'next/server';
import { AuditLogConfig } from '@/lib/config/app.config';
import { countAuditLogs, objectHistory, readAuditLogs, withCurrentDns, type AuditLogEntry, type AuditLogFilter } from '@/lib/services/audit.service';
import { EventSourceError, readDirectoryChanges } from '@/lib/services/directory-changes.service';
import { withRequestContext } from '@/lib/utils/request-context';
import { withPermission } from '@/lib/utils/rbac';
import { auditQuerySchema } from '@/lib/utils/input-validator';
import { readErrorResponse } from '../_lib/directory-write';

/** The newest rows of the app's log in an answer without paging. */
const UNPAGED_LIMIT = 5000;

function newestFirst(entries: AuditLogEntry[]): AuditLogEntry[] {
  return entries.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}

/** The filters that SQL applies to the app's log, for a change that comes from the directory. */
function matches(entry: AuditLogEntry, filter: AuditLogFilter): boolean {
  const has = (text: string | undefined, part: string) => !!text?.toLowerCase().includes(part.toLowerCase());
  const { action, objectType, severity, performedBy, history, search, success } = filter;
  return (
    (!action || action.includes(entry.action)) &&
    (!objectType || objectType.includes(entry.objectType)) &&
    (!severity || severity.includes(entry.severity)) &&
    (!performedBy || has(entry.performedBy, performedBy)) &&
    (!history || history.includes(entry.objectDn ?? '', entry.timestamp)) &&
    (success === undefined || entry.success === success) &&
    (!search || [entry.objectName, entry.performedBy, entry.details, entry.objectDn].some((text) => has(text, search)))
  );
}

/**
 * One page of both sources in one order. `changes` is a short list in memory, so
 * at most `changes.length` rows of the log can be pushed back into this page:
 * reading that many rows more, before the offset, is enough to sort it exactly.
 */
function mergedPage(filter: AuditLogFilter, changes: AuditLogEntry[], page: number, pageSize: number) {
  const logged = countAuditLogs(filter);
  const offset = (page - 1) * pageSize;
  const start = Math.max(0, Math.min(offset, logged) - changes.length);
  const rows = readAuditLogs(filter, offset + pageSize - start, start);
  const total = logged + changes.length;
  return {
    items: withCurrentDns(newestFirst([...rows, ...changes]).slice(offset - start, offset - start + pageSize)),
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  };
}

export const GET = withRequestContext(withPermission('canViewAuditLogs', async (request: NextRequest) => {
  try {
    const query = auditQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    const { page, pageSize, source, days, from, to, actor, search, dn, action, objectType, severity, success } = query;
    const asked = from ?? new Date(Date.now() - days * 86_400_000);
    // A paged list never goes further back than the log. Otherwise changes that AD
    // remembers for longer would look like all that happened then.
    const oldest = new Date(Date.now() - AuditLogConfig.retentionDays * 86_400_000);
    const startDate = page !== undefined && asked < oldest ? oldest : asked;
    const filter: AuditLogFilter = {
      startDate, endDate: to, performedBy: actor || undefined, search: search || undefined,
      history: dn ? objectHistory(dn) : undefined, action, objectType, severity, success,
    };

    // The app's own log is the source of truth: it knows who did what, and it holds
    // sign-ins, deletions and failures. Directory changes are added as separate
    // rows, because AD does not record who made them.
    const { rows, scan } = source === 'app'
      ? { rows: [], scan: 'skipped' }
      : await readDirectoryChanges(source, startDate, to);
    const changes = rows.filter((entry) => matches(entry, filter));

    if (page === undefined) {
      // Existing clients get a plain array, so everything else is told in headers.
      return NextResponse.json(withCurrentDns(newestFirst([...readAuditLogs(filter, UNPAGED_LIMIT), ...changes])), {
        headers: {
          'X-Audit-Retention-Days': String(AuditLogConfig.retentionDays),
          ...((scan === 'failed' || scan === 'limited') && { 'X-Directory-Scan': scan }),
        },
      });
    }
    return NextResponse.json({
      ...mergedPage(filter, changes, page, pageSize),
      retentionDays: AuditLogConfig.retentionDays,
      directoryScan: scan,
    });
  } catch (error) {
    if (error instanceof EventSourceError) {
      return NextResponse.json({ error: error.message, hint: error.hint }, { status: 503 });
    }
    return readErrorResponse(error, 'Audit');
  }
}));
