import { describe, it, expect } from 'vitest';
import { safeRedirect } from '@/app/login/safe-redirect';

describe('safeRedirect', () => {
  it.each([
    '/.//evil.example',
    '/..//evil.example',
    '/%2e//evil.example',
    '//evil.example',
    'https://evil.example/x',
    '/\\evil.example',
    '/login',
    '/%2f%2fevil.example',
    '/%5cevil.example',
    '/%2e%2e%2f/evil.example',
    '/%6cogin',
    'javascript:alert(1)',
  ])('rejects %s', (raw) => {
    expect(safeRedirect(raw)).toBe('/dashboard');
  });

  it('leaves the encoding of the query as it is', () => {
    const user = `/dashboard/users?id=${encodeURIComponent("CN=Sean O'Brien,OU=Finance & Legal,DC=example,DC=com")}`;
    expect(safeRedirect(user)).toBe(user.replace("'", '%27'));
    expect(new URLSearchParams(safeRedirect(user).split('?')[1]).get('id')).toContain('OU=Finance & Legal,DC=example');
    expect(safeRedirect('/dashboard/users?search=100%25')).toBe('/dashboard/users?search=100%25');
    expect(safeRedirect('/dashboard/users?search=100%')).toBe('/dashboard/users?search=100%');
  });

  it('keeps a same-origin path with its query', () => {
    expect(safeRedirect('/dashboard/users?id=jane')).toBe('/dashboard/users?id=jane');
  });
});
