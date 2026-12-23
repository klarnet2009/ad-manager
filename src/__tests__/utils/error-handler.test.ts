import { describe, it, expect, vi } from 'vitest';
import {
  getSafeErrorMessage,
  containsSensitiveData,
} from '@/lib/utils/error-handler';

describe('Error Handler', () => {
  describe('containsSensitiveData', () => {
    it('should detect passwords in messages', () => {
      expect(containsSensitiveData('Failed to verify password for user')).toBe(true);
      expect(containsSensitiveData('Password123 is invalid')).toBe(true);
    });

    it('should detect tokens and secrets', () => {
      expect(containsSensitiveData('JWT token expired: eyJhbGci...')).toBe(true);
      expect(containsSensitiveData('Invalid secret key')).toBe(true);
      expect(containsSensitiveData('Missing api_key in header')).toBe(true);
      expect(containsSensitiveData('Bearer auth failed')).toBe(true);
    });

    it('should detect credentials and LDAP bind strings', () => {
      expect(containsSensitiveData('LDAP_BIND failed for user')).toBe(true);
      expect(containsSensitiveData('Invalid credentials provided')).toBe(true);
      expect(containsSensitiveData('connection_string contains invalid host')).toBe(true);
    });

    it('should detect email addresses', () => {
      expect(containsSensitiveData('Error for user admin@domain.local')).toBe(true);
    });

    it('should return false for benign messages', () => {
      expect(containsSensitiveData('The requested user could not be found.')).toBe(false);
      expect(containsSensitiveData('Operation timed out')).toBe(false);
      expect(containsSensitiveData('')).toBe(false);
    });
  });

  describe('getSafeErrorMessage', () => {
    it('should return safe message for user not found error', () => {
      const result = getSafeErrorMessage(new Error('User not found'));
      expect(result).toBe('The requested user could not be found.');
    });

    it('returns the message of a DirectoryError unchanged', () => {
      const error = Object.assign(new Error('Active Directory rejected the password.'), { name: 'DirectoryError' });
      expect(getSafeErrorMessage(error, 'Reset password')).toBe('Active Directory rejected the password.');
    });

    it('should return safe message for group not found error', () => {
      const result = getSafeErrorMessage(new Error('Group not found'));
      expect(result).toBe('The requested group could not be found.');
    });

    it('should return safe message for invalid credentials', () => {
      const result = getSafeErrorMessage(new Error('Invalid credentials'));
      expect(result).toBe('Authentication failed. Please check your credentials.');
    });

    it('should return safe message for LDAP errors', () => {
      const result = getSafeErrorMessage(new Error('LDAP connection failed'));
      expect(result).toBe('A directory service error occurred. Please try again later.');
    });

    it('should return safe message for timeout errors', () => {
      const result = getSafeErrorMessage(new Error('timeout'));
      expect(result).toBe('The operation timed out. Please try again.');
    });

    it('should return safe message for permission errors', () => {
      const result = getSafeErrorMessage(new Error('Permission denied'));
      expect(result).toBe('You do not have permission to perform this action.');
    });

    it('should return default message for unknown errors', () => {
      const result = getSafeErrorMessage(new Error('Unknown error'));
      expect(result).toBe('An unexpected error occurred. Please try again or contact support.');
    });

    it('should handle non-Error values', () => {
      const result = getSafeErrorMessage('Some string error');
      expect(result).toBe('An unexpected error occurred. Please try again or contact support.');
    });

    it('should handle null and undefined', () => {
      const result1 = getSafeErrorMessage(null);
      const result2 = getSafeErrorMessage(undefined);
      expect(result1).toBe('An unexpected error occurred. Please try again or contact support.');
      expect(result2).toBe('An unexpected error occurred. Please try again or contact support.');
    });

    it('should mask messages containing credentials or passwords', () => {
      const result = getSafeErrorMessage(new Error('Error: password was rejected for svc_account'));
      expect(result).toBe('An internal error occurred. The details have been logged.');
    });

    it('should include context in log', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      
      getSafeErrorMessage(new Error('Test error'), 'TEST_CONTEXT');
      
      expect(consoleSpy).toHaveBeenCalledWith(
        '[TEST_CONTEXT]',
        expect.any(Error)
      );
      
      consoleSpy.mockRestore();
    });
  });
});
