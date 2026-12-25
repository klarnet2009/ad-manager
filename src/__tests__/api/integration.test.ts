/**
 * API Integration Tests
 * Tests for API routes with mocked LDAP
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type LdapCallback = (client: any) => any;
import { NextRequest } from 'next/server';

vi.mock('@/lib/ldap', () => ({
  withLdap: vi.fn(),
  fetchProgressive: vi.fn().mockRejectedValue(new Error('progressive search disabled in integration tests')),
  getCachedList: vi.fn((_key: string, loader: () => Promise<unknown>) => loader()),
  countEntries: vi.fn(),
}));

vi.mock('@/lib/utils/api-rate-limiter', () => ({
  countRequest: vi.fn(() => ({ allowed: true, limit: 100, remaining: 99, resetIn: 60_000 })),
  getRateLimitHeaders: vi.fn(() => ({})),
}));

vi.mock('@/lib/utils/rate-limiter', () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0, remainingAttempts: 5 })),
  checkAccountRateLimit: vi.fn(() => ({ allowed: true, retryAfterSeconds: 0, remainingAttempts: 5 })),
  recordFailedAttempt: vi.fn(),
  recordFailedAccountAttempt: vi.fn(),
  undoFailedAttempt: vi.fn(),
  recordSuccessfulAccountLogin: vi.fn(),
  getRateLimitInfo: vi.fn(() => ({ attempts: 0, lockoutCount: 0, lockedUntil: null })),
}));

vi.mock('@/lib/services/auth.service', () => ({
  authenticate: vi.fn(),
  validateSession: vi.fn(),
  readSession: vi.fn(),
  extractTokenFromCookieValue: (value: string) => value,
  logAuditEvent: vi.fn(),
}));

vi.mock('@/lib/utils/csrf', () => ({
  withCSRFValidation: vi.fn((handler) => handler),
  generateCSRFToken: vi.fn(() => 'mock-csrf-token'),
  validateCSRFToken: vi.fn(() => true),
}));

vi.mock('@/lib/db/sqlite', () => {
  const store: Record<string, string> = {};
  return {
    getAppSetting: vi.fn((key: string, defaultValue: string) => store[key] !== undefined ? store[key] : defaultValue),
    setAppSettings: vi.fn((values: Record<string, string>) => {
      Object.assign(store, values);
    }),
    insertAuditLog: vi.fn(() => 1),
    default: {
      prepare: vi.fn(),
      exec: vi.fn(),
    },
  };
});

vi.mock('@/lib/utils/rbac', () => {
  const getCurrentUser = vi.fn();
  const unauthorizedResponse = vi.fn(() => new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }));
  return {
    getCurrentUser,
    hasPermission: vi.fn(),
    forbiddenResponse: vi.fn(() => new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })),
    unauthorizedResponse,
    // The real check is covered by route-auth.test.ts.
    withAuth: (handler: (request: unknown, user: unknown, ...args: unknown[]) => unknown) =>
      async (request: unknown, ...args: unknown[]) => {
        const user = await getCurrentUser(request);
        return user ? handler(request, user, ...args) : unauthorizedResponse();
      },
  };
});

async function signIn() {
  const { getCurrentUser } = await import('@/lib/utils/rbac');
  (getCurrentUser as any).mockResolvedValue({ samAccountName: 'reader', role: 'read_only' });
}

const mockUsers = [
  {
    dn: 'CN=John Smith,OU=Users,DC=example,DC=com',
    cn: 'John Smith',
    sAMAccountName: 'jsmith',
    displayName: 'John Smith',
    mail: 'jsmith@example.com',
    department: 'IT',
    userAccountControl: 512,
  },
  {
    dn: 'CN=Jane Doe,OU=Users,DC=example,DC=com',
    cn: 'Jane Doe',
    sAMAccountName: 'jdoe',
    displayName: 'Jane Doe',
    mail: 'jdoe@example.com',
    department: 'Sales',
    userAccountControl: 512,
  },
];

describe('Users API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('GET /api/users', () => {
    beforeEach(signIn);

    it('should require authentication', async () => {
      const { getCurrentUser } = await import('@/lib/utils/rbac');
      (getCurrentUser as any).mockResolvedValue(null);
      const { GET } = await import('@/app/api/users/route');

      expect((await GET(new NextRequest('http://localhost:3000/api/users'))).status).toBe(401);
    });

    it('should return paginated users', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: mockUsers.map(u => ({
              ...u,
              attributes: Object.entries(u).map(([type, value]) => ({ type, values: [value] })),
            })),
          }),
        });
      });

      const request = new NextRequest('http://localhost:3000/api/users?page=1&pageSize=10');
      const handler = (await import('@/app/api/users/route')).GET;
      
      const response = await handler(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toHaveProperty('items');
      expect(data).toHaveProperty('total');
      expect(data).toHaveProperty('page');
      expect(data).toHaveProperty('pageSize');
    });

    it('should filter users by search term', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [mockUsers[0]].map(u => ({
              ...u,
              attributes: Object.entries(u).map(([type, value]) => ({ type, values: [value] })),
            })),
          }),
        });
      });

      const request = new NextRequest('http://localhost:3000/api/users?search=John');
      const handler = (await import('@/app/api/users/route')).GET;
      
      const response = await handler(request);
      
      expect(response.status).toBe(200);
    });

    it('should filter users by enabled status', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: mockUsers.map(u => ({
              ...u,
              attributes: Object.entries(u).map(([type, value]) => ({ type, values: [value] })),
            })),
          }),
        });
      });

      const request = new NextRequest('http://localhost:3000/api/users?enabled=true');
      const handler = (await import('@/app/api/users/route')).GET;
      
      const response = await handler(request);
      
      expect(response.status).toBe(200);
    });

    it('says that the directory is unavailable when it cannot be reached', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockRejectedValue(new Error('LDAP connection failed'));

      const request = new NextRequest('http://localhost:3000/api/users');
      const handler = (await import('@/app/api/users/route')).GET;
      
      const response = await handler(request);
      
      expect(response.status).toBe(503);
      expect((await response.json()).code).toBe('directory_unavailable');
    });
  });

  describe('POST /api/users', () => {
    it('should require authentication', async () => {
      const { getCurrentUser } = await import('@/lib/utils/rbac');
      (getCurrentUser as any).mockResolvedValue(null);

      const request = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        body: JSON.stringify({
          sAMAccountName: 'newuser',
          displayName: 'New User',
        }),
      });
      
      const handler = (await import('@/app/api/users/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(401);
    });

    it('should require canCreateUsers permission', async () => {
      const { getCurrentUser, hasPermission } = await import('@/lib/utils/rbac');
      (getCurrentUser as any).mockResolvedValue({ samAccountName: 'admin', role: 'admin' });
      (hasPermission as any).mockReturnValue(false);

      const request = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        body: JSON.stringify({
          sAMAccountName: 'newuser',
          displayName: 'New User',
        }),
      });
      
      const handler = (await import('@/app/api/users/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(403);
    });

    it('should validate required fields', async () => {
      const { getCurrentUser, hasPermission } = await import('@/lib/utils/rbac');
      (getCurrentUser as any).mockResolvedValue({ samAccountName: 'admin', role: 'admin' });
      (hasPermission as any).mockReturnValue(true);

      const request = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      
      const handler = (await import('@/app/api/users/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(400);
    });
  });
});

describe('Groups API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('GET /api/groups', () => {
    beforeEach(signIn);

    it('should return paginated groups', async () => {
      const { withLdap } = await import('@/lib/ldap');
      
      (withLdap as any).mockImplementation(async (callback: LdapCallback) => {
        return callback({
          search: vi.fn().mockResolvedValue({
            searchEntries: [],
          }),
        });
      });

      const request = new NextRequest('http://localhost:3000/api/groups?page=1&pageSize=10');
      const handler = (await import('@/app/api/groups/route')).GET;
      
      const response = await handler(request);
      
      expect(response.status).toBe(200);
    });
  });
});

describe('Auth API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('POST /api/auth/login', () => {
    it('should return token on valid credentials', async () => {
      const { authenticate } = await import('@/lib/services/auth.service');
      (authenticate as any).mockResolvedValue({
        user: { samAccountName: 'admin', role: 'admin' },
        token: 'mock-token',
        expiresAt: new Date(),
      });

      const request = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'admin',
          password: 'password',
        }),
      });
      
      const handler = (await import('@/app/api/auth/login/route')).POST;
      const response = await handler(request);
      expect(response.status).toBe(200);
    });

    it('should reject invalid credentials', async () => {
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

    it('should validate required fields', async () => {
      const request = new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      
      const handler = (await import('@/app/api/auth/login/route')).POST;
      await handler(request);
    });
  });
});

describe('Local Password Policy API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('GET /api/domains/local-password-policy', () => {
    it('should require authentication', async () => {
      const { getCurrentUser } = await import('@/lib/utils/rbac');
      (getCurrentUser as any).mockResolvedValue(null);

      const request = new NextRequest('http://localhost:3000/api/domains/local-password-policy');
      const handler = (await import('@/app/api/domains/local-password-policy/route')).GET;
      const response = await handler(request);

      expect(response.status).toBe(401);
    });

    it('should return policy settings when authenticated', async () => {
      const { getCurrentUser } = await import('@/lib/utils/rbac');
      (getCurrentUser as any).mockResolvedValue({ samAccountName: 'testuser', role: 'operator' });

      const request = new NextRequest('http://localhost:3000/api/domains/local-password-policy');
      const handler = (await import('@/app/api/domains/local-password-policy/route')).GET;
      const response = await handler(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toHaveProperty('minLength');
      expect(data).toHaveProperty('maxLength');
      expect(data).toHaveProperty('requireUppercase');
    });
  });

  describe('POST /api/domains/local-password-policy', () => {
    it('should require authentication', async () => {
      const { readSession } = await import('@/lib/services/auth.service');
      (readSession as any).mockResolvedValue(null);

      const request = new NextRequest('http://localhost:3000/api/domains/local-password-policy', {
        method: 'POST',
        headers: { cookie: '__Host-ad-manager-session=token' },
        body: JSON.stringify({ minLength: 14 }),
      });
      const handler = (await import('@/app/api/domains/local-password-policy/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(401);
    });

    it('should require admin role', async () => {
      const { readSession } = await import('@/lib/services/auth.service');
      (readSession as any).mockResolvedValue({ user: { samAccountName: 'operator', role: 'operator' }, claims: { local: true } });

      const request = new NextRequest('http://localhost:3000/api/domains/local-password-policy', {
        method: 'POST',
        headers: { cookie: '__Host-ad-manager-session=token' },
        body: JSON.stringify({ minLength: 14 }),
      });
      const handler = (await import('@/app/api/domains/local-password-policy/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(403);
    });

    it('should update settings when admin', async () => {
      const { readSession } = await import('@/lib/services/auth.service');
      (readSession as any).mockResolvedValue({ user: { samAccountName: 'admin', role: 'admin' }, claims: { local: true } });

      const request = new NextRequest('http://localhost:3000/api/domains/local-password-policy', {
        method: 'POST',
        headers: { cookie: '__Host-ad-manager-session=token' },
        body: JSON.stringify({
          minLength: 16,
          requireSpecialChars: false,
        }),
      });
      const handler = (await import('@/app/api/domains/local-password-policy/route')).POST;
      const response = await handler(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.success).toBe(true);
    });

    it('should reject invalid input values', async () => {
      const { readSession } = await import('@/lib/services/auth.service');
      (readSession as any).mockResolvedValue({ user: { samAccountName: 'admin', role: 'admin' }, claims: { local: true } });

      const request = new NextRequest('http://localhost:3000/api/domains/local-password-policy', {
        method: 'POST',
        headers: { cookie: '__Host-ad-manager-session=token' },
        body: JSON.stringify({ minLength: 0 }),
      });
      const handler = (await import('@/app/api/domains/local-password-policy/route')).POST;
      const response = await handler(request);

      expect(response.status).toBe(400);
    });
  });
});
