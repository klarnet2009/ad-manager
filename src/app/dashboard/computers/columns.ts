import type { TableColumn } from '@/components/ui/Table';
import type { ColumnDefinition } from '@/hooks/useColumnVisibility';
import type { ComputerRow } from '@/lib/types/dto';

/**
 * The columns without their content, so that the placeholder of the page draws
 * the same header. The keys are the sort keys of the server.
 */
export const COMPUTER_COLUMNS: TableColumn<ComputerRow>[] = [
  { key: 'name', header: 'Name', sortable: true, mobile: 'title', leadingIcon: true },
  { key: 'operatingSystem', header: 'Operating system', sortable: true, width: '22%', hideBelow: 'md', mobile: 'subtitle' },
  { key: 'dNSHostName', header: 'DNS host name', sortable: true, width: '22%', hideBelow: 'xl', mobile: 'hidden' },
  { key: 'description', header: 'Description', sortable: true, width: '20%', hideBelow: 'lg', mobile: 'hidden' },
  { key: 'location', header: 'Location', sortable: true, width: '14%', hideBelow: 'lg', mobile: 'hidden' },
  { key: 'enabled', header: 'Status', sortable: true, width: '7.5rem', mobile: 'trailing' },
  { key: 'lastLogon', header: 'Last logon', sortable: true, firstDirection: 'desc', numeric: true, width: '9.5rem', hideBelow: 'sm', mobile: 'hidden' },
  { key: 'actions', header: '', width: '4.5rem' },
];

/** Percent of the table that the columns with a relative width may take. */
const MAX_SHARE = 50;
const HIDDEN_AT_FIRST = ['description', 'location'];

/** The menu "Columns". A column without a name cannot be chosen. */
export const COMPUTER_COLUMN_CHOICES: ColumnDefinition[] = COMPUTER_COLUMNS.map(({ key, header }) => ({
  key,
  label: String(header),
  required: key === 'name' || key === 'actions',
  defaultVisible: !HIDDEN_AT_FIRST.includes(key),
}));

/** With the optional columns the shared ones move together, so that the name keeps its room. */
export function fitColumns<T extends { width?: string }>(columns: T[]): T[] {
  const share = ({ width }: T) => (width?.endsWith('%') ? parseFloat(width) : 0);
  const scale = Math.min(1, MAX_SHARE / columns.reduce((sum, column) => sum + share(column), 0));
  return columns.map((column) => (share(column) ? { ...column, width: `${(share(column) * scale).toFixed(1)}%` } : column));
}

export const FIRST_COLUMNS = COMPUTER_COLUMNS.filter(({ key }) => !HIDDEN_AT_FIRST.includes(key));
