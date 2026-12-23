/**
 * Login route status codes, with authentication mocked
 *
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/services/auth.service', () => ({
  authenticate: vi.fn(),
  validateSession: vi.fn(),
  logAuditEvent: vi.fn(),
}));

vi.mock('@/lib/ldap', () => ({
  withLdap: vi.fn(),
}));

vi.mock('@/lib/utils/rbac', () => ({
  getCurrentUser: vi.fn(),
  hasPermission: vi.fn(),
}));

describe('POST /api/auth/login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe('Login Process', () => {
    it('should attempt login with valid credentials', async () => {
      const { authenticate } = await import('@/lib/services/auth.service');
      
      (authenticate as any).mockResolvedValue({
        user: {
          dn: 'CN=Admin,OU=Users,DC=example,DC=com',
          samAccountName: 'admin',
          displayName: 'Admin User',
          email: 'admin@example.com',
        },
        token: 'mock-jwt-token',
        expiresAt: new Date(Date.now() + 3600000),
      });

      const csrfToken = 'valid-csrf-token';
      const request = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify({
          username: 'admin',
          password: 'ValidPassword123!',
        }),
      });
      
      request.cookies.set('csrf-token', csrfToken);

      const handler = (await import('@/app/api/auth/login/route')).POST;
      const response = await handler(request);

      expect(authenticate).toHaveBeenCalled();
      expect(response.status).toBe(200);
      expect(response.cookies.get('__Host-ad-manager-session')?.value).toBe('mock-jwt-token');
      expect(await response.text()).not.toContain('mock-jwt-token');
    });

    it('should fail login with invalid credentials', async () => {
      const { authenticate } = await import('@/lib/services/auth.service');
      
      (authenticate as any).mockRejectedValue(new Error('Invalid credentials'));

      const request = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'admin',
          password: 'wrongpassword',
        }),
      });

      const handler = (await import('@/app/api/auth/login/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(401);
    });

    it('should fail login with empty credentials', async () => {
      const request = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: '',
          password: '',
        }),
      });

      const handler = (await import('@/app/api/auth/login/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(400);
    });
  });
});
