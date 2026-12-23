import { describe, it, expect } from 'vitest';
import {
  generatePassword,
  checkPasswordRequirements,
  calculatePasswordStrength,
} from '@/lib/utils/password-generator';

describe('Password Generator & Requirements', () => {
  describe('generatePassword', () => {
    it('should generate a password of the requested length', () => {
      const pwd = generatePassword(20);
      expect(pwd.length).toBe(20);
    });

    it('should default to 16 characters and meet all complexity rules', () => {
      const pwd = generatePassword();
      expect(pwd.length).toBe(16);
      const reqs = checkPasswordRequirements(pwd);
      expect(reqs.isValid).toBe(true);
      expect(reqs.minLength).toBe(true);
      expect(reqs.hasUpper).toBe(true);
      expect(reqs.hasLower).toBe(true);
      expect(reqs.hasNumber).toBe(true);
      expect(reqs.hasSpecial).toBe(true);
    });
  });

  describe('checkPasswordRequirements', () => {
    it('should validate strong passwords', () => {
      const res = checkPasswordRequirements('StrongP@ssw0rd123');
      expect(res.isValid).toBe(true);
      expect(res.minLength).toBe(true);
      expect(res.hasUpper).toBe(true);
      expect(res.hasLower).toBe(true);
      expect(res.hasNumber).toBe(true);
      expect(res.hasSpecial).toBe(true);
    });

    it('should reject short passwords', () => {
      const res = checkPasswordRequirements('P@1a');
      expect(res.isValid).toBe(false);
      expect(res.minLength).toBe(false);
    });

    it('should identify missing character classes', () => {
      const res = checkPasswordRequirements('nouppercase123!');
      expect(res.isValid).toBe(false);
      expect(res.hasUpper).toBe(false);
      expect(res.hasLower).toBe(true);
      expect(res.hasNumber).toBe(true);
      expect(res.hasSpecial).toBe(true);
    });
  });

  describe('calculatePasswordStrength', () => {
    it('should return Weak for empty or simple passwords', () => {
      expect(calculatePasswordStrength('').score).toBe(0);
      expect(calculatePasswordStrength('abc').label).toBe('Weak');
    });

    it('should return Strong for long complex passwords', () => {
      const result = calculatePasswordStrength('SuperComplexP@ssw0rd!2026');
      expect(result.score).toBe(4);
      expect(result.label).toBe('Strong');
      expect(result.percent).toBe(100);
    });
  });
});
