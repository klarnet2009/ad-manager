import { describe, it, expect } from 'vitest';
import { groupExportColumns, toCSV } from '@/lib/utils/export';

/** Cells of one CSV text as a spreadsheet reads it: a quote counts only at the start of a cell. */
function cells(csv: string, separator: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i <= csv.length) {
    let cell = '';
    if (csv[i] === '"') {
      for (i++; i < csv.length; i++) {
        if (csv[i] !== '"') cell += csv[i];
        else if (csv[i + 1] === '"') cell += csv[++i];
        else break;
      }
      i++;
    }
    while (i < csv.length && csv[i] !== separator && csv[i] !== '\n' && csv[i] !== '\r') cell += csv[i++];
    out.push(cell);
    i++;
  }
  return out;
}

describe('CSV export', () => {
  it.each([';', ',', '\t'])('leaves no formula cell when the file is split on %j', (separator) => {
    for (const value of ['Ivan;=1+1;', 'x\n=1+1', 'Ivan;"=1+1;', 'x\n"=1+1', 'a; =1', '\r=1', 'a;\t=1', 'a\t@cmd', ' =1', 'a,=1']) {
      // The plain first column puts the quote of the second one in the middle of the line.
      const columns = [{ key: 'id', header: 'id' }, { key: 'a', header: 'a' }];
      const csv = toCSV({ filename: 'x', columns, data: [{ id: 'user', a: value }] });
      for (const cell of cells(csv, separator)) expect(cell, `${JSON.stringify(value)} in ${csv}`).not.toMatch(/^\s*[=+\-@]/);
    }
  });

  it('does not change ordinary text', () => {
    const row = (a: string) => toCSV({ filename: 'x', columns: [{ key: 'a', header: 'a' }], data: [{ a }] }).slice(2);
    expect(row('ok; fine')).toBe('ok; fine');
    expect(row('a-b;c')).toBe('a-b;c');
    expect(row('CN=a,OU=b; CN=c,OU=d')).toBe('"CN=a,OU=b; CN=c,OU=d"');
  });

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
