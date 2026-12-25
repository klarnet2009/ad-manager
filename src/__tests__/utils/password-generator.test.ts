import { describe, it, expect } from 'vitest';
import {
  generatePassword,
  checkPasswordRequirements,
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

    it('counts the special characters that Active Directory names, and no letters or spaces', () => {
      for (const sign of '~!@#$%^&*_-+=`|\\(){}[]:;"\'<>,.?/') expect(checkPasswordRequirements(`Abcdef12345${sign}`).hasSpecial).toBe(true);
      for (const text of ['Parole1234āžš', 'Abcdef 12345']) expect(checkPasswordRequirements(text).hasSpecial).toBe(false);
    });

    it('checks only the rules that are on, and the maximum', () => {
      const rules = { minLength: 4, maxLength: 6, requireUppercase: false, requireLowercase: false, requireNumbers: false, requireSpecialChars: false };
      expect(checkPasswordRequirements('ab cd', rules).isValid).toBe(true);
      expect(checkPasswordRequirements('ab cdef', rules)).toMatchObject({ maxLength: false, isValid: false });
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
});
