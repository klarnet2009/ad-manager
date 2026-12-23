import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  checkRateLimit,
  recordFailedAttempt,
  recordSuccessfulLogin,
  getRateLimitInfo,
  recordFailedAccountAttempt,
  checkAccountRateLimit,
  undoFailedAttempt,
} from '@/lib/utils/rate-limiter';

describe('Rate Limiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('checkRateLimit', () => {
    it('should allow requests within limit', () => {
      const ip = 'test-ip-1-' + Math.random().toString(36).substring(7);
      const result = checkRateLimit(ip);
      
      expect(result.allowed).toBe(true);
      expect(result.remainingAttempts).toBe(5);
    });

    it('should track multiple failed attempts', () => {
      const ip = 'test-ip-2-' + Math.random().toString(36).substring(7);
      recordFailedAttempt(ip);
      recordFailedAttempt(ip);
      const result = checkRateLimit(ip);
      
      expect(result.allowed).toBe(true);
      expect(result.remainingAttempts).toBe(3);
    });

    it('should reject when limit exceeded', () => {
      const ip = 'test-ip-3-' + Math.random().toString(36).substring(7);
      for (let i = 0; i < 5; i++) {
        recordFailedAttempt(ip);
      }
      const result = checkRateLimit(ip);
      
      expect(result.allowed).toBe(false);
      expect(result.remainingAttempts).toBe(0);
    });

    it('should clear on successful login', () => {
      const ip = 'test-ip-4-' + Math.random().toString(36).substring(7);
      for (let i = 0; i < 3; i++) {
        recordFailedAttempt(ip);
      }
      recordSuccessfulLogin(ip);
      const result = checkRateLimit(ip);
      
      expect(result.allowed).toBe(true);
      expect(result.remainingAttempts).toBe(5);
    });
  });

  describe('getRateLimitInfo', () => {
    it('should return info about rate limit state', () => {
      const ip = 'test-ip-5-' + Math.random().toString(36).substring(7);
      recordFailedAttempt(ip);
      recordFailedAttempt(ip);
      const info = getRateLimitInfo(ip);
      
      expect(info.attempts).toBe(2);
      expect(info.lockoutCount).toBe(0);
      expect(info.lockedUntil).toBeNull();
    });

    it('should return zero attempts for new IP', () => {
      const ip = 'new-ip-' + Math.random().toString(36).substring(7);
      const info = getRateLimitInfo(ip);
      
      expect(info.attempts).toBe(0);
      expect(info.lockoutCount).toBe(0);
    });
  });

  describe('Account Rate Limiting', () => {
    it('should track account-level failed attempts', () => {
      const user = 'testuser-' + Math.random().toString(36).substring(7);
      recordFailedAccountAttempt(user);
      recordFailedAccountAttempt(user);
      const result = checkAccountRateLimit(user);
      
      expect(result.allowed).toBe(true);
      expect(result.remainingAttempts).toBe(3);
    });

    it('should use one bucket however the name is typed', () => {
      const user = 'Mixed-' + Math.random().toString(36).substring(7);
      for (const typed of [user, ` ${user}`, `${user}  `, user.toUpperCase(), user.toLowerCase()]) {
        recordFailedAccountAttempt(typed);
      }
      expect(checkAccountRateLimit(user).allowed).toBe(false);
    });
  });

  describe('undoFailedAttempt', () => {
    it('should take back one attempt and keep the earlier ones', () => {
      const ip = 'undo-ip-' + Math.random().toString(36).substring(7);
      for (let i = 0; i < 4; i++) recordFailedAttempt(ip);
      undoFailedAttempt(ip);
      expect(checkRateLimit(ip).remainingAttempts).toBe(2);
    });

    it('should take back the lockout that the attempt triggered', () => {
      const ip = 'undo-lock-ip-' + Math.random().toString(36).substring(7);
      for (let i = 0; i < 5; i++) recordFailedAttempt(ip);
      undoFailedAttempt(ip);
      expect(checkRateLimit(ip)).toMatchObject({ allowed: true, remainingAttempts: 1 });
    });
  });
});
