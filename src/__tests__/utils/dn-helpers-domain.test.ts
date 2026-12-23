import { describe, expect, it } from 'vitest';
import { dnsDomainFromBaseDn, parentDn, rdnOf, rdnValue, rdnValueEscaped } from '@/lib/utils/dn-helpers';

describe('spaces at the end of a name', () => {
  it.each([
    ['an escaped space is part of the name', 'OU=Sales\\ ,DC=example,DC=com', 'Sales\\ ', 'Sales '],
    ['a space after an escaped space is not', 'OU=Sales\\   ,DC=example,DC=com', 'Sales\\ ', 'Sales '],
    // ldapts would not see the comma after a plain escaped backslash, so it is written in hex.
    ['a space after an escaped backslash is not', 'OU=Sales\\\\ ,DC=example,DC=com', 'Sales\\5C', 'Sales\\'],
    ['a non-breaking space is part of the name', 'OU=Sales\u00a0,DC=example,DC=com', 'Sales\u00a0', 'Sales\u00a0'],
    ['plain spaces are not', ' OU = Sales  , DC=example,DC=com', 'Sales', 'Sales'],
  ])('%s', (_name, dn, escaped, plain) => {
    expect(rdnValueEscaped(dn)).toBe(escaped);
    expect(rdnValue(dn)).toBe(plain);
    expect(parentDn(dn)).toBe('DC=example,DC=com');
  });

  it('are kept in a parent', () => {
    expect(parentDn('CN=Alice,OU=Sales\\ ,DC=example,DC=com')).toBe('OU=Sales\\ ,DC=example,DC=com');
    expect(rdnOf('OU=Sales\\ ')).toBe('OU=Sales\\ ');
    expect(parentDn('CN=Alice,OU=Sales\u00a0,DC=example,DC=com')).toBe('OU=Sales\u00a0,DC=example,DC=com');
  });
});

it('reads a name with a long run of spaces inside quickly', () => {
  const name = `a${' '.repeat(50_000)}b`;
  const start = performance.now();
  expect(rdnValue(`CN=${name},DC=example,DC=com`)).toBe(name);
  expect(performance.now() - start).toBeLessThan(100);
});

describe('dnsDomainFromBaseDn', () => {
  it('joins DC RDNs into a DNS name', () => {
    expect(dnsDomainFromBaseDn('DC=corp,DC=local')).toBe('corp.local');
    expect(dnsDomainFromBaseDn('OU=Users,DC=example,DC=com')).toBe('example.com');
  });

  it('returns null when the DN has no DC components', () => {
    expect(dnsDomainFromBaseDn('')).toBeNull();
    expect(dnsDomainFromBaseDn('CN=Admin,OU=People')).toBeNull();
  });
});
