import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Table, { type TableColumn, type TableProps } from '@/components/ui/Table';
import { DataTable } from '@/components/ui/Table';
import { useSelection } from '@/hooks/useSelection';

interface Person {
  id: string;
  name: string;
  username: string;
}

const people: Person[] = ['Ada', 'Bob', 'Cid', 'Dan'].map((name, i) => ({ id: String(i + 1), name, username: name.toLowerCase() }));

const columns: TableColumn<Person>[] = [
  { key: 'name', header: 'Name', mobile: 'title', sortable: true },
  { key: 'username', header: 'Username', mobile: 'subtitle' },
  { key: 'actions', header: '', mobile: 'actions', render: (_value, row) => <button type="button">Edit {row.name}</button> },
];

const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
const selectedNames = () => screen.getAllByRole('row').filter((r) => r.getAttribute('aria-selected') === 'true').map((r) => r.textContent?.slice(0, 3));

function List({ onOpen = () => {}, openAtStart = null, ...props }: Partial<TableProps<Person>> & { onOpen?: (id: string) => void; openAtStart?: string | null }) {
  const selection = useSelection();
  const [openId, setOpenId] = useState<string | null>(openAtStart);
  return (
    <>
      <button type="button" onClick={() => setOpenId(null)}>Close inspector</button>
      <Table
        label="People"
        columns={columns}
        data={people}
        keyExtractor={(p) => p.id}
        selection={selection}
        openId={openId}
        onRowClick={(p) => {
          onOpen(p.id);
          setOpenId(p.id);
        }}
        {...props}
      />
      <output>{selection.count}</output>
    </>
  );
}

describe('Table without onRowClick', () => {
  it('is a plain table with one tree for desktop and phone', () => {
    render(<Table columns={columns} data={people} keyExtractor={(p) => p.id} label="People" />);
    expect(screen.getByRole('table', { name: 'People' })).toBeTruthy();
    expect(screen.getAllByText('Ada')).toHaveLength(1);
    expect(row('Ada').hasAttribute('tabindex')).toBe(false);
  });

  it('keeps the former selection props working', () => {
    const onSelectRow = vi.fn();
    const onSelectAllRows = vi.fn();
    render(
      <Table columns={columns} data={people} keyExtractor={(p) => p.id} selectable selectedIds={['2']} onSelectRow={onSelectRow} onSelectAllRows={onSelectAllRows} />
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ada' }));
    expect(onSelectRow).toHaveBeenCalledWith('1');
    expect((screen.getByRole('checkbox', { name: 'Select Bob' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /select all/i }));
    expect(onSelectAllRows).toHaveBeenCalled();
  });
});

describe('Table as a list of objects', () => {
  it('opens a row from any cell, but not from a control in it', () => {
    const onOpen = vi.fn();
    render(<List onOpen={onOpen} />);
    fireEvent.click(screen.getByText('bob'));
    expect(onOpen).toHaveBeenLastCalledWith('2');
    expect(row('Bob').getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Cid' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('has one stop for Tab and moves with arrows, J and K', () => {
    render(<List />);
    expect(screen.getAllByRole('row').filter((r) => r.tabIndex === 0 && r.hasAttribute('tabindex'))).toEqual([row('Ada')]);
    row('Ada').focus();
    fireEvent.keyDown(row('Ada'), { key: 'ArrowDown' });
    fireEvent.keyDown(row('Bob'), { key: 'j' });
    expect(document.activeElement).toBe(row('Cid'));
    fireEvent.keyDown(row('Cid'), { key: 'k' });
    expect(document.activeElement).toBe(row('Bob'));
    expect(row('Ada').tabIndex).toBe(-1);
  });

  it('goes up from the first row into the header and back', () => {
    render(<List />);
    row('Ada').focus();
    fireEvent.keyDown(row('Ada'), { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Sort by Name' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('Ada'));
  });

  it('takes an open inspector along, and waits when it refuses', () => {
    const { rerender } = render(<List openAtStart="1" />);
    row('Ada').focus();
    fireEvent.keyDown(row('Ada'), { key: 'ArrowDown' });
    expect(row('Bob').getAttribute('aria-current')).toBe('true');
    expect(document.activeElement).toBe(row('Bob'));

    rerender(<List openAtStart="1" onRowClick={() => {}} />);
    fireEvent.keyDown(row('Bob'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row('Bob'));
  });

  it('gives the focus back to the row when the inspector closes', async () => {
    render(<List openAtStart="3" />);
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(screen.getByRole('button', { name: 'Close inspector' }));
    await waitFor(() => expect(document.activeElement).toBe(row('Cid')));
  });

  it('selects with Space, extends with Shift and clears with Escape', () => {
    render(<List />);
    row('Bob').focus();
    fireEvent.keyDown(row('Bob'), { key: ' ' });
    fireEvent.keyDown(row('Bob'), { key: 'ArrowDown', shiftKey: true });
    fireEvent.keyDown(row('Cid'), { key: 'ArrowDown', shiftKey: true });
    expect(selectedNames()).toEqual(['Bob', 'Cid', 'Dan']);
    fireEvent.keyDown(row('Dan'), { key: 'ArrowUp', shiftKey: true });
    expect(selectedNames()).toEqual(['Bob', 'Cid']);
    fireEvent.keyDown(row('Cid'), { key: 'Escape' });
    expect(screen.getByRole('status').textContent).toBe('0');
  });

  it('selects a range from checkbox to checkbox with Shift', () => {
    render(<List />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ada' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cid' }), { shiftKey: true });
    expect(selectedNames()).toEqual(['Ada', 'Bob', 'Cid']);
  });

  it('leaves keys of a control inside a row alone', () => {
    const onOpen = vi.fn();
    render(<List onOpen={onOpen} />);
    const edit = screen.getByRole('button', { name: 'Edit Ada' });
    edit.focus();
    fireEvent.keyDown(edit, { key: 'Enter' });
    fireEvent.keyDown(edit, { key: 'x' });
    expect(onOpen).not.toHaveBeenCalled();
    expect(selectedNames()).toEqual([]);
    fireEvent.keyDown(edit, { key: 'Escape' });
    expect(document.activeElement).toBe(row('Ada'));
  });
});

describe('Table states', () => {
  it('sorts dates and counts from the highest first', () => {
    const onSort = vi.fn();
    render(<List columns={[...columns.slice(0, 2), { key: 'id', header: 'Members', sortable: true, firstDirection: 'desc' }]} onSort={onSort} sortKey="name" sortDirection="asc" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Members' }));
    expect(onSort).toHaveBeenLastCalledWith('id', 'desc');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Name' }));
    expect(onSort).toHaveBeenLastCalledWith('name', 'desc');
  });

  it('shows the real header while loading, hidden from assistive technology', () => {
    render(<List isLoading data={[]} />);
    expect(screen.queryByRole('grid')).toBeNull();
    expect(screen.getByText('Username')).toBeTruthy();
    expect(screen.getAllByRole('status')[0].textContent).toBe('Loading…');
  });

  it('never shows a failure as an empty list', () => {
    render(<List data={[]} error="No answer" emptyMessage="No users" />);
    expect(screen.getByRole('alert').textContent).toContain('No answer');
    expect(screen.queryByText('No users')).toBeNull();
  });

  it('waits instead of saying that nothing is there while a new answer is on its way', () => {
    const { rerender } = render(<Table columns={[{ key: 'name', header: 'Name' }]} data={[]} keyExtractor={() => ''} emptyMessage="No groups match" isUpdating />);
    expect(screen.queryByText('No groups match')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Loading');
    rerender(<Table columns={[{ key: 'name', header: 'Name' }]} data={[]} keyExtractor={() => ''} emptyMessage="No groups match" />);
    expect(screen.getByText('No groups match')).toBeTruthy();
  });

  it('puts a heading above each group', () => {
    render(<List groupLabel={(p) => (p.id < '3' ? 'Today' : 'Yesterday')} />);
    const texts = within(screen.getByRole('grid')).getAllByRole('row').map((r) => r.textContent);
    expect(texts[1]).toBe('Today');
    expect(texts[4]).toBe('Yesterday');
  });

  it('applies a page number on Enter, not while it is typed', () => {
    const onPageChange = vi.fn();
    render(<DataTable columns={columns} data={people} keyExtractor={(p) => p.id} pagination={{ page: 3, pageSize: 4, total: 80, onPageChange }} />);
    const field = screen.getByLabelText('Current page');
    fireEvent.change(field, { target: { value: '12' } });
    expect(onPageChange).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(12);
  });
});
