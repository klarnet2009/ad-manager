/**
 * CSV files of lists: all rows of the current filter, or the selected ones.
 */

import type { ListPage } from '@/lib/types/dto';
import { toAdTimeIso } from './ad-time';

export interface ExportColumn {
  key: string;
  header: string;
  transform?: (value: any, row: any) => string;
}

export interface ExportOptions {
  filename: string;
  columns: ExportColumn[];
  data: any[];
}

/**
 * Escape CSV field value
 */
export function escapeCSV(value: string): string {
  // A plain number cannot be a formula, and with an apostrophe it could not be sorted or added up.
  if (/^-?\d+(\.\d+)?$/.test(value)) return value;
  // A leading apostrophe stops spreadsheets from running directory text as a formula. Many
  // regional settings split a line on `;`, so a cell can also start inside the value.
  const safe = value.replace(/(?<=^|[;\t\r\n])(?=[ "]*[=+\-@\t\r])/g, "'");
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Convert data to CSV string
 */
export function toCSV(options: ExportOptions): string {
  const { columns, data } = options;

  const headers = columns.map(col => escapeCSV(col.header)).join(',');

  const rows = data.map(row => {
    return columns.map(col => {
      let value = row[col.key];
      if (col.transform) {
        value = col.transform(value, row);
      }
      return escapeCSV(String(value ?? ''));
    }).join(',');
  });

  return [headers, ...rows].join('\n');
}

/**
 * Download CSV file
 */
export function downloadCSV(csv: string, filename: string): void {
  // Excel reads a file without the byte order mark in the regional code page and breaks ā, š and ж.
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);

  link.setAttribute('href', url);
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  link.style.visibility = 'hidden';

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
}

/**
 * Export data to CSV file
 */
export function exportToCSV(options: ExportOptions): void {
  const csv = toCSV(options);
  downloadCSV(csv, options.filename);
}

/** The largest page that the server gives. */
const EXPORT_PAGE_SIZE = 1000;

export interface FetchAllOptions {
  /** Called after each page. `total` is a lower bound while the server still reads. */
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
  /** Stop when so many rows are read. */
  limit?: number;
}

/**
 * Reads every page of a list, for an export and for "Select all". It rejects
 * when one page fails, so nothing incomplete is taken for the whole.
 * `limited` means that the directory holds more rows than these.
 */
export async function fetchAll<Row extends { id: string }>(
  fetchPage: (request: { page: number; pageSize: number; signal?: AbortSignal }) => Promise<ListPage<Row>>,
  { onProgress, signal, limit = Infinity }: FetchAllOptions = {}
): Promise<{ rows: Row[]; limited: boolean }> {
  const rows = new Map<string, Row>();
  for (let page = 1; ; page++) {
    const answer = await fetchPage({ page, pageSize: EXPORT_PAGE_SIZE, signal });
    // A row can move to the next page between two requests.
    for (const row of answer.items) rows.set(row.id, row);
    onProgress?.(rows.size, Math.max(answer.total, rows.size));
    const isLast = page >= answer.totalPages || answer.items.length === 0;
    if (isLast || rows.size >= limit) {
      return { rows: [...rows.values()].slice(0, limit), limited: answer.limited === true || !isLast || rows.size > limit };
    }
  }
}

const yesNo = (value: unknown) => (value ? 'Yes' : 'No');
const STATE_LABELS: Record<string, string> = { active: 'Enabled', disabled: 'Disabled', expired: 'Expired', locked: 'Locked' };

/** For `UserRow`. An empty "Last logon" means that AD knows of none. */
export const userExportColumns: ExportColumn[] = [
  { key: 'name', header: 'Name' },
  { key: 'samAccountName', header: 'Username' },
  { key: 'userPrincipalName', header: 'User principal name' },
  { key: 'accountState', header: 'Status', transform: (v) => STATE_LABELS[v] ?? '' },
  { key: 'mail', header: 'Email' },
  { key: 'givenName', header: 'First name' },
  { key: 'sn', header: 'Last name' },
  { key: 'title', header: 'Title' },
  { key: 'department', header: 'Department' },
  { key: 'company', header: 'Company' },
  { key: 'telephoneNumber', header: 'Phone' },
  { key: 'mobile', header: 'Mobile' },
  { key: 'lastLogon', header: 'Last logon', transform: toAdTimeIso },
  { key: 'accountExpires', header: 'Account expires', transform: (v) => toAdTimeIso(v) || 'Never' },
  { key: 'pwdLastSet', header: 'Password last set', transform: toAdTimeIso },
  { key: 'whenCreated', header: 'Created', transform: toAdTimeIso },
  { key: 'dn', header: 'Distinguished name' },
  { key: 'memberOf', header: 'Groups', transform: (v) => (Array.isArray(v) ? v.join('; ') : '') },
];

/** For `PasswordRow`. */
export const passwordExportColumns: ExportColumn[] = [
  { key: 'name', header: 'Name' },
  { key: 'samAccountName', header: 'Username' },
  { key: 'mail', header: 'Email' },
  { key: 'accountState', header: 'Status', transform: (v) => STATE_LABELS[v] ?? '' },
  { key: 'passwordExpiresAt', header: 'Password expires', transform: toAdTimeIso },
  { key: 'daysUntilExpiry', header: 'Days left' },
  { key: 'pwdLastSet', header: 'Password last set', transform: toAdTimeIso },
  { key: 'dn', header: 'Distinguished name' },
];

/** For `ComputerRow`. */
export const computerExportColumns: ExportColumn[] = [
  { key: 'name', header: 'Name' },
  { key: 'dnsHostName', header: 'DNS host name' },
  { key: 'operatingSystem', header: 'Operating system' },
  { key: 'operatingSystemVersion', header: 'Version' },
  { key: 'enabled', header: 'Status', transform: (v) => (v ? 'Enabled' : 'Disabled') },
  { key: 'lastLogon', header: 'Last logon', transform: toAdTimeIso },
  { key: 'location', header: 'Location' },
  { key: 'managedBy', header: 'Managed by' },
  { key: 'description', header: 'Description' },
  { key: 'whenCreated', header: 'Created', transform: toAdTimeIso },
  { key: 'dn', header: 'Distinguished name' },
];

/** For `NamedObject`: the members of one group. */
export const memberExportColumns: ExportColumn[] = [
  { key: 'name', header: 'Name' },
  { key: 'samAccountName', header: 'Username' },
  { key: 'kind', header: 'Type' },
  { key: 'mail', header: 'Email' },
  { key: 'dn', header: 'Distinguished name' },
];

/** For `GroupRow`. */
export const groupExportColumns: ExportColumn[] = [
  { key: 'name', header: 'Group name' },
  { key: 'description', header: 'Description' },
  { key: 'groupType', header: 'Type' },
  { key: 'groupScope', header: 'Scope' },
  { key: 'mail', header: 'Email' },
  { key: 'managedBy', header: 'Managed by' },
  // Empty for Domain Users and the like: AD does not list who belongs to them.
  { key: 'members', header: 'Member count', transform: (v, row) => (row.hasPrimaryMembers ? '' : `${Array.isArray(v) ? v.length : 0}${row.membersArePartial ? '+' : ''}`) },
  { key: 'whenCreated', header: 'Created', transform: toAdTimeIso },
  { key: 'whenChanged', header: 'Modified', transform: toAdTimeIso },
  { key: 'id', header: 'Distinguished name' },
];

const asText = (value: unknown) =>
  value == null || value === '' ? '(empty)' : Array.isArray(value) ? value.join(', ') : String(value);

/** For `AuditEvent`. To write the labels of the screen, replace the `transform` of "action". */
export const auditExportColumns: ExportColumn[] = [
  { key: 'timestamp', header: 'Time', transform: toAdTimeIso },
  { key: 'action', header: 'Action' },
  { key: 'objectType', header: 'Target type' },
  { key: 'objectName', header: 'Target' },
  { key: 'objectDn', header: 'Target DN' },
  { key: 'performedBy', header: 'Actor' },
  { key: 'performedByDn', header: 'Actor DN' },
  { key: 'severity', header: 'Severity' },
  { key: 'success', header: 'Success', transform: yesNo },
  { key: 'errorMessage', header: 'Error' },
  {
    key: 'changes',
    header: 'Changes',
    transform: (v) =>
      Object.entries((v ?? {}) as Record<string, { old: unknown; new: unknown }>)
        .map(([name, change]) => `${name}: ${asText(change?.old)} to ${asText(change?.new)}`)
        .join('; '),
  },
  { key: 'details', header: 'Details' },
  { key: 'ipAddress', header: 'IP address' },
  { key: 'id', header: 'Event ID' },
];

/**
 * Generate filename with timestamp
 */
export function generateFilename(prefix: string): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `${prefix}_${timestamp}`;
}
