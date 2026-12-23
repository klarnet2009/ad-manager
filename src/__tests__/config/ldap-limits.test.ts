import { describe, it, expect, vi } from 'vitest';
import { PaginationDefaults, LDAPSearchBases, LDAPSearchLimits } from '@/lib/config';
import { SqliteRateLimiter, InMemoryRateLimiter } from '@/lib/utils/rate-limiter';

describe('LDAP Search Limits and Pagination Configuration', () => {
  it('defines PaginationDefaults with page size caps', () => {
    expect(PaginationDefaults).toBeDefined();
    expect(PaginationDefaults.pageSize).toBe(20);
    expect(PaginationDefaults.maxPageSize).toBe(100);
    expect(PaginationDefaults.maxSearchResults).toBe(1000);
  });

  it('defines LDAPSearchLimits with server page size and query caps', () => {
    expect(LDAPSearchLimits).toBeDefined();
    expect(LDAPSearchLimits.pageSize).toBe(100);
    expect(LDAPSearchLimits.maxResults).toBe(10000);
    expect(LDAPSearchLimits.timeout).toBe(30000);
    expect(LDAPSearchLimits.serverPageSize).toBe(1000);
  });
});

it('uses search bases that the setup wizard sets after the start', () => {
  vi.stubEnv('LDAP_SEARCH_BASE', 'DC=later,DC=example');
  vi.stubEnv('LDAP_USERS_BASE', '');
  expect(LDAPSearchBases.users).toBe('DC=later,DC=example');
  expect(LDAPSearchBases.gpos).toBe('CN=Policies,CN=System,DC=later,DC=example');
  vi.unstubAllEnvs();
});

describe('IRateLimiter implementations', () => {
  it('InMemoryRateLimiter tracks failures and allows reset on success', () => {
    const limiter = new InMemoryRateLimiter();
    const testIp = '192.168.1.50';

    expect(limiter.check(testIp).allowed).toBe(true);
    expect(limiter.check(testIp).remainingAttempts).toBe(5);

    limiter.recordFailure(testIp);
    limiter.recordFailure(testIp);
    expect(limiter.check(testIp).remainingAttempts).toBe(3);

    limiter.recordSuccess(testIp);
    expect(limiter.check(testIp).remainingAttempts).toBe(5);
  });

  it('InMemoryRateLimiter locks out after max attempts', () => {
    const limiter = new InMemoryRateLimiter();
    const testIp = '192.168.1.51';

    for (let i = 0; i < 4; i++) {
      const locked = limiter.recordFailure(testIp);
      expect(locked).toBe(false);
    }
    const lockedOn5th = limiter.recordFailure(testIp);
    expect(lockedOn5th).toBe(true);

    const status = limiter.check(testIp);
    expect(status.allowed).toBe(false);
    expect(status.remainingAttempts).toBe(0);
    expect(status.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('SqliteRateLimiter adheres to IRateLimiter contract', () => {
    const limiter = new SqliteRateLimiter();
    const result = limiter.check('10.0.0.1');
    expect(result).toHaveProperty('allowed');
    expect(result).toHaveProperty('remainingAttempts');
    expect(result).toHaveProperty('retryAfterSeconds');
  });
});
