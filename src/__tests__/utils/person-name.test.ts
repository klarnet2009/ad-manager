import { describe, expect, it } from 'vitest';
import { initials, suggestLogonName } from '@/lib/utils/person-name';

describe('suggestLogonName', () => {
  it.each([
    ['Jānis', 'Bērziņš', 'j.berzins'],
    ['Žanis', 'Keyboard-Tester', 'z.keyboard-tester'],
    ['Sean', "O'Brien", 's.obrien'],
    ['Lærke', 'Sørensen Ærø', 'l.sorensenaero'],
    ['Anna', '', 'anna'],
    ['Jane', '-', 'j'],
    ['', 'Weiß', 'weiss'],
    ['', '', ''],
  ])('%s %s gives "%s"', (first, last, expected) => expect(suggestLogonName(first, last)).toBe(expected));

  it('does not guess the spelling of a name in another alphabet', () => {
    expect(suggestLogonName('Анна', 'Берзиня')).toBe('');
  });

  it('stays within the 20 characters of sAMAccountName and ends with a letter', () => {
    const name = suggestLogonName('Maximiliana', 'Hohenzollern-Sigmar-ingen');
    expect(name.length).toBeLessThanOrEqual(20);
    expect(name).toMatch(/[a-z]$/);
  });
});

describe('initials', () => {
  it.each([
    ['Anna Bērziņa', 'AB'],
    ['Last, First', 'LF'],
    ['svc-adm', 'SA'],
    ['Žanis', 'Ž'],
    ['', ''],
  ])('%s gives "%s"', (name, expected) => expect(initials(name)).toBe(expected));
});
