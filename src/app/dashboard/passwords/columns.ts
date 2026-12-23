import type { TableColumn } from '@/components/ui/Table';
import type { ColumnDefinition } from '@/hooks/useColumnVisibility';
import type { PasswordRow } from '@/lib/types/dto';

/**
 * The columns without their content, so that the placeholder of the page draws
 * the same header. The keys are the sort keys of the server.
 */
export const PASSWORD_COLUMNS: TableColumn<PasswordRow>[] = [
  { key: 'displayName', header: 'Name', sortable: true, mobile: 'title' },
  { key: 'samAccountName', header: 'Username', sortable: true, width: '9.5rem', hideBelow: 'sm', mobile: 'subtitle' },
  { key: 'mail', header: 'Email', width: '20%', hideBelow: 'xl', mobile: 'hidden' },
  { key: 'daysUntilExpiry', header: 'Time left', sortable: true, numeric: true, width: '11.5rem', mobile: 'trailing' },
  { key: 'passwordExpires', header: 'Expires', sortable: true, numeric: true, width: '10.5rem', hideBelow: 'md', mobile: 'hidden' },
  { key: 'passwordLastSet', header: 'Last set', sortable: true, numeric: true, width: '10.5rem', hideBelow: 'lg', mobile: 'hidden' },
  { key: 'actions', header: '', width: '6rem' },
];

/** It says the same as "Expires", less the maximum age. */
const HIDDEN_AT_FIRST = 'passwordLastSet';

/** The menu "Columns". A column without a name cannot be chosen. */
export const PASSWORD_COLUMN_CHOICES: ColumnDefinition[] = PASSWORD_COLUMNS.map(({ key, header }) => ({
  key,
  label: String(header),
  required: key === 'displayName' || key === 'daysUntilExpiry' || key === 'actions',
  defaultVisible: key !== HIDDEN_AT_FIRST,
}));

export const FIRST_COLUMNS = PASSWORD_COLUMNS.filter(({ key }) => key !== HIDDEN_AT_FIRST);
