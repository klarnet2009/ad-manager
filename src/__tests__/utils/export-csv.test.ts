import { describe, it, expect } from 'vitest';
import { groupExportColumns, toCSV } from '@/lib/utils/export';

describe('CSV export', () => {
  it.each(['=1+1', '+1', '-1', '@cmd', '\tx', '\rx'])('neutralises a cell starting with %j', (value) => {
    const csv = toCSV({ filename: 'x', columns: [{ key: 'a', header: 'a' }], data: [{ a: value }] });
    const cell = csv.slice('a\n'.length).replace(/^"/, '');
    expect(cell.startsWith("'")).toBe(true);
  });

  it('does not give the first part of a large group as its member count', () => {
    const columns = groupExportColumns.filter(({ key }) => key === 'members');
    const data = [{ members: ['a', 'b'], membersArePartial: true }, { members: ['a'] }];
    expect(toCSV({ filename: 'x', columns, data })).toBe('Member Count\n2+\n1');
  });

  it('quotes a carriage return', () => {
    const csv = toCSV({ filename: 'x', columns: [{ key: 'a', header: 'a' }], data: [{ a: 'x\ry' }] });
    expect(csv).toBe('a\n"x\ry"');
  });
});
