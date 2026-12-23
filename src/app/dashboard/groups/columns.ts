import type { TableColumn } from '@/components/ui/Table';
import type { ColumnDefinition } from '@/hooks/useColumnVisibility';
import type { GroupRow } from '@/lib/types/dto';

/**
 * The columns without their content, so that the placeholder of the page draws
 * the same header. The keys are the sort keys of the server. Beside an open
 * group the description leaves first: cut to a few words it says nothing, and
 * the names need its room.
 */
export const GROUP_COLUMNS: TableColumn<GroupRow>[] = [
  { key: 'name', header: 'Name', sortable: true, mobile: 'title', leadingIcon: true },
  { key: 'description', header: 'Description', sortable: true, width: '32%', hideBelow: 'md', mobile: 'subtitle' },
  { key: 'groupType', header: 'Type', width: '7.5rem', hideBelow: 'xl', mobile: 'hidden' },
  { key: 'groupScope', header: 'Scope', width: '8rem', hideBelow: 'sm', mobile: 'hidden' },
  { key: 'memberCount', header: 'Members', sortable: true, firstDirection: 'desc', numeric: true, align: 'right', width: '7.25rem', mobile: 'trailing' },
  { key: 'actions', header: '', width: '4.5rem' },
];

/** The menu "Columns". A column without a name cannot be chosen. */
export const GROUP_COLUMN_CHOICES: ColumnDefinition[] = GROUP_COLUMNS.map(({ key, header }) => ({
  key,
  label: String(header),
  required: key === 'name' || key === 'actions',
}));
