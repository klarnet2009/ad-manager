import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveChallenge,
  getChallenge,
  clearChallenge,
  validateChallengeIP,
} from '@/lib/db/sqlite';

describe('WebAuthn Challenge Security', () => {
  beforeEach(() => {
    clearChallenge('test_challenge_1');
    clearChallenge('test_challenge_2');
    clearChallenge('test_challenge_ip');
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
});
