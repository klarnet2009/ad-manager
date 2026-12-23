import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveWebAuthnChallenge,
  getWebAuthnChallenge,
  clearWebAuthnChallenge,
} from '@/lib/utils/rate-limiter';
import {
  saveChallenge,
  getChallenge,
  clearChallenge,
  validateChallengeIP,
  validateChallengeSession,
} from '@/lib/db/sqlite';

describe('WebAuthn Challenge Security', () => {
  beforeEach(() => {
    clearChallenge('test_challenge_1');
    clearChallenge('test_challenge_2');
    clearChallenge('test_challenge_ip');
    clearChallenge('test_challenge_session');
  });

  describe('saveChallenge and getChallenge in SQLite', () => {
    it('persists challenge with sessionToken, IP and userAgent', () => {
      saveChallenge(
        'test_challenge_1',
        'raw_challenge_123',
        'user-uuid-1',
        '192.168.1.100',
        'preferred',
        'jwt-session-token-xyz',
        'Mozilla/5.0 TestBrowser',
      );

      const retrieved = getChallenge('test_challenge_1');
      expect(retrieved).toBeDefined();
      expect(retrieved?.challenge).toBe('raw_challenge_123');
      expect(retrieved?.userId).toBe('user-uuid-1');
      expect(retrieved?.ipAddress).toBe('192.168.1.100');
      expect(retrieved?.sessionToken).toBe('jwt-session-token-xyz');
      expect(retrieved?.userAgent).toBe('Mozilla/5.0 TestBrowser');
    });

    it('clears challenge on clearChallenge', () => {
      saveChallenge('test_challenge_2', 'raw_challenge_456', 'user-uuid-2');
      expect(getChallenge('test_challenge_2')).toBeDefined();

      clearChallenge('test_challenge_2');
      expect(getChallenge('test_challenge_2')).toBeUndefined();
    });
  });

  describe('IP Binding Validation', () => {
    it('validates matching IP address', () => {
      saveChallenge('test_challenge_ip', 'c1', undefined, '10.0.0.5');
      expect(validateChallengeIP('test_challenge_ip', '10.0.0.5')).toBe(true);
    });

    it('rejects mismatching IP address', () => {
      saveChallenge('test_challenge_ip', 'c1', undefined, '10.0.0.5');
      expect(validateChallengeIP('test_challenge_ip', '10.0.0.6')).toBe(false);
    });

    it('allows localhost variants', () => {
      saveChallenge('test_challenge_ip', 'c1', undefined, '127.0.0.1');
      expect(validateChallengeIP('test_challenge_ip', '::1')).toBe(true);
    });
  });

  describe('Session Binding Validation', () => {
    it('validates matching session token', () => {
      saveChallenge('test_challenge_session', 'c2', undefined, '127.0.0.1', 'preferred', 'valid-session-jwt');
      expect(validateChallengeSession('test_challenge_session', 'valid-session-jwt')).toBe(true);
    });

    it('rejects mismatching session token', () => {
      saveChallenge('test_challenge_session', 'c2', undefined, '127.0.0.1', 'preferred', 'valid-session-jwt');
      expect(validateChallengeSession('test_challenge_session', 'attacker-session-jwt')).toBe(false);
    });
  });

  describe('WebAuthn Challenge Rate-Limiter Wrappers', () => {
    it('saves and retrieves challenge when session and IP match', () => {
      saveWebAuthnChallenge(
        'reg_admin',
        'reg_challenge_token',
        '192.168.1.50',
        'admin-session-token',
        300000,
        'Chrome',
      );

      const result = getWebAuthnChallenge('reg_admin', 'admin-session-token', '192.168.1.50', 'Chrome');
      expect(result).not.toBeNull();
      expect(result?.challenge).toBe('reg_challenge_token');
    });

    it('rejects and clears challenge when session token mismatches', () => {
      saveWebAuthnChallenge(
        'reg_admin2',
        'reg_challenge_token2',
        '192.168.1.50',
        'admin-session-token-orig',
      );

      const result = getWebAuthnChallenge('reg_admin2', 'wrong-session-token', '192.168.1.50');
      expect(result).toBeNull();
      // Challenge should be destroyed
      expect(getChallenge('reg_admin2')).toBeUndefined();
    });

    it('rejects and clears challenge when IP mismatches', () => {
      saveWebAuthnChallenge(
        'reg_admin3',
        'reg_challenge_token3',
        '192.168.1.50',
        'admin-session-token',
      );

      const result = getWebAuthnChallenge('reg_admin3', 'admin-session-token', '192.168.1.99');
      expect(result).toBeNull();
      // Challenge should be destroyed
      expect(getChallenge('reg_admin3')).toBeUndefined();
    });

    it('clears challenge on clearWebAuthnChallenge', () => {
      saveWebAuthnChallenge('auth_session_x', 'challenge_x', '127.0.0.1');
      clearWebAuthnChallenge('auth_session_x');
      expect(getWebAuthnChallenge('auth_session_x')).toBeNull();
    });
  });
});
