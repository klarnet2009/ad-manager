import type { TableColumn } from '@/components/ui/Table';
import type { ColumnDefinition } from '@/hooks/useColumnVisibility';
import type { AuditEvent } from '@/lib/types/dto';

/**
 * The columns without their content, so that the placeholder of the page draws
 * the same header. The log has one order, newest first, so none can be sorted.
 * On a wide table the sentence stops at a width that reads well, and the
 * details take the rest.
 */
export const AUDIT_COLUMNS: TableColumn<AuditEvent>[] = [
  { key: 'timestamp', header: 'Time', numeric: true, width: '6.75rem', mobile: 'subtitle' },
  { key: 'action', header: 'Event', className: '@min-[72rem]:w-[32rem] @min-[100rem]:w-[40rem]', mobile: 'title' },
  { key: 'severity', header: 'Severity', width: '6rem', hideBelow: 'md', mobile: 'hidden' },
  { key: 'performedBy', header: 'Username', width: '9.5rem', hideBelow: 'sm', mobile: 'hidden' },
  { key: 'ipAddress', header: 'Source IP', width: '9rem', hideBelow: 'lg', mobile: 'hidden' },
  { key: 'details', header: 'Details', hideBelow: 'xl', mobile: 'hidden' },
];

/** The menu "Columns". */
export const AUDIT_COLUMN_CHOICES: ColumnDefinition[] = AUDIT_COLUMNS.map(({ key, header }) => ({
  key,
  label: String(header),
  required: key === 'timestamp' || key === 'action',
  defaultVisible: key !== 'severity',
}));
