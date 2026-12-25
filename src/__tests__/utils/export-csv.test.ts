import { describe, it, expect, vi } from 'vitest';
import { toUserRow } from '@/lib/types/dto';
import { auditExportColumns, escapeCSV, fetchAll, groupExportColumns, toCSV, userExportColumns } from '@/lib/utils/export';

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

  it('writes a negative number as a number, and still guards everything else that starts with a minus', () => {
    expect(['-100', '-3', '0', '-1.5'].map(escapeCSV)).toEqual(['-100', '-3', '0', '-1.5']);
    expect(['-1+1', '-3;=1', '+371 2000', '-'].map(escapeCSV)).toEqual(["'-1+1", "'-3;'=1", "'+371 2000", "'-"]);
  });

  it('does not change ordinary text', () => {
    const row = (a: string) => toCSV({ filename: 'x', columns: [{ key: 'a', header: 'a' }], data: [{ a }] }).slice(2);
    expect(row('ok; fine')).toBe('ok; fine');
    expect(row('a-b;c')).toBe('a-b;c');
    expect(row('CN=a,OU=b; CN=c,OU=d')).toBe('"CN=a,OU=b; CN=c,OU=d"');
  });

  it.each(['=1+1', '+1', '-1+1', '@cmd', '\tx', '\rx'])('neutralises a cell starting with %j', (value) => {
    const csv = toCSV({ filename: 'x', columns: [{ key: 'a', header: 'a' }], data: [{ a: value }] });
    const cell = csv.slice('a\n'.length).replace(/^"/, '');
    expect(cell.startsWith("'")).toBe(true);
  });

  it('does not give the first part of a large group as its member count', () => {
    const columns = groupExportColumns.filter(({ key }) => key === 'members');
    const data = [{ members: ['a', 'b'], membersArePartial: true }, { members: ['a'] }, { members: [], hasPrimaryMembers: true }];
    expect(toCSV({ filename: 'x', columns, data })).toBe('Member count\n2+\n1\n');
  });

  it('quotes a carriage return', () => {
    const csv = toCSV({ filename: 'x', columns: [{ key: 'a', header: 'a' }], data: [{ a: 'x\ry' }] });
    expect(csv).toBe('a\n"x\ry"');
  });
});

describe('export columns', () => {
  const line = (columns: typeof userExportColumns, row: object) => {
    const [head, body] = toCSV({ filename: 'x', columns, data: [row] }).split('\n');
    return Object.fromEntries(head.split(',').map((name, i) => [name, body.split(',')[i]]));
  };

  it('does not write "Never" for a sign-in that AD does not know', () => {
    const row = line(userExportColumns, toUserRow({ dn: 'CN=A', samAccountName: 'a', userAccountControl: 514 }));
    expect(row).toMatchObject({ Name: 'a', Status: 'Disabled', 'Last logon': '', 'Account expires': 'Never' });
  });

  it('gives an auditor the target, the changed values and the reason of a failure', () => {
    const row = line(auditExportColumns, {
      id: '7',
      objectDn: 'CN=A',
      success: false,
      errorMessage: 'No rights',
      changes: { title: { old: '', new: 'Clerk' } },
    });
    expect(row).toMatchObject({ 'Target DN': 'CN=A', Error: 'No rights', Changes: 'title: (empty) to Clerk', 'Event ID': '7' });
  });
});

describe('fetchAll', () => {
  const page = (ids: string[], page: number, totalPages: number, more = {}) => ({
    items: ids.map((id) => ({ id })),
    total: ids.length,
    page,
    totalPages,
    ...more,
  });

  it('reads until the last page, not until the estimated total, and drops repeated rows', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce(page(['a', 'b'], 1, 2, { totalIsEstimate: true }))
      .mockResolvedValueOnce(page(['b', 'c'], 2, 3, { totalIsEstimate: true }))
      .mockResolvedValueOnce(page(['d'], 3, 3));
    const { rows, limited } = await fetchAll(fetchPage);
    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(limited).toBe(false);
  });

  it('rejects when one page fails, so no half list is written', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce(page(['a'], 1, 2)).mockRejectedValueOnce(new Error('gone'));
    await expect(fetchAll(fetchPage)).rejects.toThrow('gone');
  });

  it('says when there are more rows than it returns', async () => {
    expect(await fetchAll(async () => page(['a'], 1, 1, { limited: true }))).toMatchObject({ limited: true });
    expect(await fetchAll(async ({ page: n }) => page([`a${n}`], n, 9), { limit: 2 })).toMatchObject({
      rows: [{ id: 'a1' }, { id: 'a2' }],
      limited: true,
    });
  });
});
