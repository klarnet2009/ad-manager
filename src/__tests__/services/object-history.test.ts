import { describe, expect, it } from 'vitest';
import { DnTimeline, dnKey, type DnStep } from '@/lib/services/object-history';

const SALES = 'CN=Bob,OU=Sales,DC=example,DC=com';
const IT = 'CN=Bob,OU=IT,DC=example,DC=com';
const LAB = 'CN=Bob,OU=Lab,DC=example,DC=com';
/** Each step one second after the one before: T0, T1 and so on. */
const at = (second: number) => `2026-12-01T10:00:${String(second).padStart(2, '0')}.000Z`;
const timeline = (...steps: Pick<DnStep, 'from' | 'to'>[]) => new DnTimeline(steps.map((step, i) => ({ id: i + 1, at: at(i), ...step })));
const names = (periods: { dn: string }[]) => periods.map(({ dn }) => dn);

describe('the DNs of one object', () => {
  const moved = timeline({ to: SALES }, { from: SALES, to: IT }, { from: IT, to: LAB });

  it.each([SALES, IT, LAB])('are found from %s', (dn) => {
    expect(names(moved.history(dn)).sort()).toEqual([IT, LAB, SALES].sort());
  });

  it('lead to where the object is now, from each time', () => {
    expect(moved.currentDn(SALES, { timestamp: at(0), id: '1' })).toBe(LAB);
    expect(moved.currentDn(IT, { timestamp: at(1), id: '2' })).toBe(LAB);
    expect(moved.currentDn(LAB, { timestamp: at(9), id: '99' })).toBe(LAB);
  });

  it('come to an end after a move and its Undo', () => {
    const undone = timeline({ from: SALES, to: IT }, { from: IT, to: SALES });
    expect(new Set(names(undone.history(SALES)))).toEqual(new Set([SALES, IT]));
    expect(undone.currentDn(SALES, { timestamp: at(0), id: '0' })).toBe(SALES);
  });

  it('do not mix two people who had the same DN one after the other', () => {
    const reused = timeline({ from: SALES, to: IT }, { to: SALES }, { from: SALES, to: LAB });
    // The second Bob: not in IT, and his time in Sales starts when he was created.
    expect(names(reused.history(LAB))).toEqual([LAB, SALES]);
    expect(reused.history(LAB)[1]).toEqual({ dn: SALES, since: at(1), until: at(2) });
    // The first Bob: in Sales only until he moved.
    expect(reused.history(IT)).toEqual([{ dn: IT }, { dn: SALES, until: at(0) }]);
  });

  it('end with the deletion of the object', () => {
    const deleted = timeline({ from: SALES, to: IT }, { from: IT });
    expect(deleted.currentDn(SALES, { timestamp: at(0), id: '0' })).toBeNull();
    expect(names(deleted.history(IT))).toEqual([IT, SALES]);
  });

  it('change with every OU above the object, whatever is escaped', () => {
    const renamed = timeline(
      { from: 'OU=C#,DC=example,DC=com', to: 'OU=Dev,OU=Labs,DC=example,DC=com' },
      { from: 'OU=Labs,DC=example,DC=com', to: 'OU=Research,DC=example,DC=com' },
    );
    const before = 'CN=Doe\\, Jane,OU=Team,OU=C\\#,DC=example,DC=com';
    const now = 'CN=Doe\\, Jane,OU=Team,OU=Dev,OU=Research,DC=example,DC=com';
    expect(renamed.currentDn(before, { timestamp: at(0), id: '0' })).toBe(now);
    expect(names(renamed.history(now)).map(dnKey)).toContain(dnKey(before));
    expect(renamed.currentDn('CN=Eve,OU=Other,DC=example,DC=com', { timestamp: at(0), id: '0' })).toBe('CN=Eve,OU=Other,DC=example,DC=com');
  });
});
