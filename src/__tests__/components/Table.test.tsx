import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Table, { type TableColumn } from '@/components/ui/Table';

interface Person {
  id: string;
  name: string;
  username: string;
  status: string;
}

const people: Person[] = [
  { id: '1', name: 'Ada Lovelace', username: 'alovelace', status: 'Enabled' },
];

const columns: TableColumn<Person>[] = [
  { key: 'name', header: 'Display name', mobilePriority: 'primary' },
  { key: 'username', header: 'Username' },
  { key: 'status', header: 'Status' },
  {
    key: 'actions',
    header: '',
    mobilePriority: 'actions',
    render: (_value, row) => <button type="button">Edit {row.name}</button>,
  },
];

describe('responsive Table', () => {
  it('renders a dedicated mobile list and a desktop table from the same data', () => {
    render(
      <Table
        columns={columns}
        data={people}
        keyExtractor={(row) => row.id}
        mobileLabel="People cards"
        scrollLabel="People table"
      />
    );

    const mobileList = screen.getByRole('list', { name: 'People cards' });
    const card = within(mobileList).getByRole('listitem');

    expect(within(card).getByRole('heading', { name: 'Ada Lovelace' })).toBeDefined();
    expect(within(card).getByText('Username')).toBeDefined();
    expect(within(card).getByText('alovelace')).toBeDefined();
    expect(within(card).getByText('Status')).toBeDefined();
    expect(within(card).getByRole('button', { name: 'Edit Ada Lovelace' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'People table' })).toBeDefined();
    expect(screen.getByRole('table')).toBeDefined();
  });

  it('supports row selection from a comfortable mobile target', () => {
    const onSelectRow = vi.fn();
    render(
      <Table
        columns={columns}
        data={people}
        keyExtractor={(row) => row.id}
        selectable
        selectedIds={[]}
        onSelectRow={onSelectRow}
        mobileLabel="People cards"
      />
    );

    const mobileList = screen.getByRole('list', { name: 'People cards' });
    const selectionLabel = within(mobileList).getByLabelText('Select Ada Lovelace');
    expect(selectionLabel.closest('label')?.className).toContain('min-h-11');

    fireEvent.click(selectionLabel);
    expect(onSelectRow).toHaveBeenCalledWith('1');
  });

  it('can hide low-value columns from mobile cards without hiding them on desktop', () => {
    const adaptedColumns: TableColumn<Person>[] = [
      ...columns,
      { key: 'id', header: 'Internal ID', mobilePriority: 'hidden' },
    ];

    render(
      <Table
        columns={adaptedColumns}
        data={people}
        keyExtractor={(row) => row.id}
        mobileLabel="People cards"
      />
    );

    const mobileList = screen.getByRole('list', { name: 'People cards' });
    expect(within(mobileList).queryByText('Internal ID')).toBeNull();
    expect(within(screen.getByRole('table')).getByText('Internal ID')).toBeDefined();
  });
});
