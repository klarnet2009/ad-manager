import type { TableColumn } from '@/components/ui/Table';
import type { GpoRow } from '@/lib/types/dto';

/** The columns without their content, for the page and its placeholder. */
export const POLICY_COLUMNS: TableColumn<GpoRow>[] = [
  { key: 'name', header: 'Name', sortable: true, mobile: 'title' },
  { key: 'description', header: 'Description', width: '20%', hideBelow: 'xl', mobile: 'hidden' },
  { key: 'links', header: 'Linked to', sortable: true, firstDirection: 'desc', width: '12rem', mobile: 'subtitle' },
  { key: 'status', header: 'Status', sortable: true, width: '13.25rem', hideBelow: 'sm', mobile: 'hidden' },
  { key: 'modified', header: 'Last change', sortable: true, firstDirection: 'desc', numeric: true, width: '10.5rem', hideBelow: 'md', mobile: 'hidden' },
  { key: 'actions', header: '', width: '3.75rem' },
];
