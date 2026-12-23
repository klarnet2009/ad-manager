import type { TableColumn } from '@/components/ui/Table';
import type { ColumnDefinition } from '@/hooks/useColumnVisibility';
import type { UserRow } from '@/lib/types/dto';

/**
 * The columns without their content, so that the placeholder of the page draws
 * the same header. The keys are the sort keys of the server.
 */
export const USER_COLUMNS: TableColumn<UserRow>[] = [
  { key: 'displayName', header: 'Name', sortable: true, mobile: 'title' },
  { key: 'title', header: 'Title', sortable: true, width: '16%', hideBelow: 'xl', mobile: 'hidden' },
  { key: 'samAccountName', header: 'Username', sortable: true, width: '9.5rem', mobile: 'subtitle' },
  { key: 'mail', header: 'Email', sortable: true, width: '20%', hideBelow: 'lg', mobile: 'hidden' },
  { key: 'accountState', header: 'Status', sortable: true, width: '7.5rem', mobile: 'trailing' },
  { key: 'lastLogon', header: 'Last logon', sortable: true, firstDirection: 'desc', numeric: true, width: '9.5rem', hideBelow: 'md', mobile: 'hidden' },
  { key: 'actions', header: '', width: '6rem' },
];

/** The menu "Columns". A column without a name cannot be chosen. */
export const USER_COLUMN_CHOICES: ColumnDefinition[] = USER_COLUMNS.map(({ key, header }) => ({
  key,
  label: String(header),
  required: key === 'displayName' || key === 'actions',
}));
