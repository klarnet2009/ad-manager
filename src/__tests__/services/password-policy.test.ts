import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validatePasswordComplexity } from '@/lib/config/password-policy.config';

describe('Password policy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('validatePasswordComplexity', () => {
    it('should return valid for a strong password', () => {
      const result = validatePasswordComplexity('StrongP@ss123');
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should return error for password less than 12 characters', () => {
      const result = validatePasswordComplexity('Short1!');
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Password must be at least 12 characters');
    });

    it('should return error for password exceeding 256 characters', () => {
      const longPassword = 'A1!' + 'a'.repeat(256);
      const result = validatePasswordComplexity(longPassword);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Password must not exceed 256 characters');
    });

    it('should return error for missing uppercase letter', () => {
      const result = validatePasswordComplexity('lowercase1!');
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Password must contain at least one uppercase letter');
    });

    it('should return error for missing lowercase letter', () => {
      const result = validatePasswordComplexity('UPPERCASE1!');
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Password must contain at least one lowercase letter');
    });

    it('should return error for missing number', () => {
      const result = validatePasswordComplexity('NoNumber!');
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Password must contain at least one number');
    });

    it('should return error for missing special character', () => {
      const result = validatePasswordComplexity('NoSpecial1');
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Password must contain at least one special character');
    });

    it('should return multiple errors for weak password', () => {
      const result = validatePasswordComplexity('weak');
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(1);
    });
  });

});
