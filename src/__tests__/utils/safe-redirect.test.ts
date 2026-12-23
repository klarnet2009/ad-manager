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
  ])('rejects %s', (raw) => {
    expect(safeRedirect(raw)).toBe('/dashboard');
  });

  it('keeps a same-origin path with its query', () => {
    expect(safeRedirect('/dashboard/users?id=jane')).toBe('/dashboard/users?id=jane');
  });
});
