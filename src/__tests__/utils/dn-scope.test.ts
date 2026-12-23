import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isDnInUserScope, isDnUnderBase, isInDomainControllersOu, isSameDn, MAX_DN_LENGTH, parseDn } from '@/lib/utils/dn-scope';

beforeEach(() => {
  vi.stubEnv('LDAP_BASE_DN', 'DC=example,DC=com');
});

describe('parseDn', () => {
  it.each([
    'CN=R&D,OU=IT,DC=example,DC=com',
    'CN=Sales / West #2 [new]!,OU=IT,DC=example,DC=com',
    'CN=Roe\\, Jane,OU=IT,DC=example,DC=com',
    'CN=\\#1 \\"A\\" \\+ B\\=C\\\\D,OU=IT,DC=example,DC=com',
    'CN=O’Neil – Älva,OU=IT,DC=example,DC=com',
    'CN=50% off,OU=IT,DC=example,DC=com',
  ])('accepts every legal character: %s', (dn) => {
    expect(isDnInUserScope(dn)).toBe(true);
  });

  it.each([
    '',
    'no dn',
    'CN=',
    'CN=a,,DC=com',
    ',CN=a',
    'CN=a,',
    'CN=a\\',
    'CN=a\\zz,DC=com',
    'CN=a\\ff,DC=com',
    'CN=a+OU=b,DC=com',
    'CN=a;DC=com',
    'CN="a",DC=com',
    'CN=#0403,DC=com',
    'CN=a\nb,DC=com',
    '2.5.4.3=a,DC=com',
    '<GUID=0123>',
  ])('refuses %j', (dn) => {
    expect(parseDn(dn)).toBeNull();
  });

  it('refuses a DN that is too long without reading it', () => {
    const longest = `CN=${'a'.repeat(MAX_DN_LENGTH - 3)}`;
    expect(parseDn(longest)).toHaveLength(1);
    expect(parseDn(`${longest}a`)).toBeNull();
    const huge = 'CN=a,'.repeat(1_800_000) + 'DC=example,DC=com';
    const start = performance.now();
    expect(parseDn(huge)).toBeNull();
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe('scope', () => {
  it('is not fooled by an escaped comma before the base', () => {
    expect(isDnUnderBase('CN=x\\,DC=example,DC=com')).toBe(false);
    expect(isDnUnderBase('CN=x,DC=other,DC=com')).toBe(false);
    expect(isDnUnderBase('CN=x,OU=a,dc=EXAMPLE, dc=com')).toBe(true);
  });

  it.each([
    'CN=System,DC=example,DC=com',
    'CN=x,CN=System,DC=example,DC=com',
    'CN=x, cn = system , DC=example,DC=com',
    'CN=x,CN=S\\79stem,DC=example,DC=com',
    'CN=x,CN=Sýstem,DC=example,DC=com',
    'CN=x,CN=Configuration,DC=example,DC=com',
    'CN=x,CN=Schema,DC=example,DC=com',
    'DC=zone,CN=MicrosoftDNS,DC=DomainDnsZones,DC=example,DC=com',
    'CN=x,CN=Users,DC=child,DC=example,DC=com',
  ])('refuses %s', (dn) => {
    expect(isDnInUserScope(dn)).toBe(false);
  });

  it('allows the base itself and an ordinary object called System', () => {
    expect(isDnInUserScope('DC=example,DC=com')).toBe(true);
    expect(isDnInUserScope('CN=System,OU=Groups,DC=example,DC=com')).toBe(true);
    expect(isDnInUserScope('CN=x,OU=System,DC=example,DC=com')).toBe(true);
  });

  it('is always false without a base', () => {
    vi.stubEnv('LDAP_BASE_DN', '');
    expect(isDnUnderBase('CN=x,DC=example,DC=com')).toBe(false);
  });

  it('recognises the Domain Controllers OU', () => {
    expect(isInDomainControllersOu('CN=DC01, ou=domain  controllers,DC=example,DC=com')).toBe(true);
    expect(isInDomainControllersOu('CN=PC01,OU=Domain Controllers,OU=Lab,DC=example,DC=com')).toBe(false);
  });
});

it('compares DNs by meaning', () => {
  expect(isSameDn('CN=Roe\\2c Jane,DC=example,DC=com', 'cn=roe\\, jane, dc=example, dc=com')).toBe(true);
  expect(isSameDn('CN=a,DC=example,DC=com', 'CN=b,DC=example,DC=com')).toBe(false);
  // Also decides who gets a role, so a look-alike name must not match.
  expect(isSameDn('CN=Ádmins,DC=example,DC=com', 'CN=Admins,DC=example,DC=com')).toBe(false);
  expect(isSameDn('', '')).toBe(false);
});
