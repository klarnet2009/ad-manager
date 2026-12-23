import { describe, it, expect, vi } from 'vitest';
import {
  getSafeErrorMessage,
  createErrorResponse,
  createSafeErrorResponse,
  containsSensitiveData,
  sanitizeErrorMessage,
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

  describe('sanitizeErrorMessage', () => {
    it('should mask sensitive strings', () => {
      const sanitized = sanitizeErrorMessage(new Error('Failed due to secret token: abc123xyz'));
      expect(sanitized).toBe('An internal error occurred. The details have been logged.');
    });

    it('should strip stack traces and internal markers', () => {
      const errorWithStack = new Error('Database error\n    at Object.run (C:/app/src/lib.ts:10:5)');
      const sanitized = sanitizeErrorMessage(errorWithStack);
      expect(sanitized).not.toContain('C:/app/src/lib.ts');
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

  describe('createErrorResponse', () => {
    it('should create error response with default status', () => {
      const result = createErrorResponse(new Error('Test error'));
      
      expect(result).toEqual({
        error: expect.any(String),
        status: 400,
      });
    });

    it('should create error response with custom status', () => {
      const result = createErrorResponse(new Error('Test error'), 'TEST', 500);
      
      expect(result).toEqual({
        error: expect.any(String),
        status: 500,
      });
    });

    it('should create error response with context', () => {
      const result = createErrorResponse(new Error('Test error'), 'TEST');
      
      expect(result.error).toBe('An unexpected error occurred. Please try again or contact support.');
      expect(result.status).toBe(400);
    });
  });

  describe('createSafeErrorResponse', () => {
    it('should create error response with errorId and default status', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const result = createSafeErrorResponse(new Error('Test error'), 'API_USERS');

      expect(result.error).toBe('An unexpected error occurred. Please try again or contact support.');
      expect(result.status).toBe(400);
      expect(result.errorId).toMatch(/^ERR-[A-Z0-9]+-[A-Z0-9]+$/);
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining(`[${result.errorId}][API_USERS]`),
        expect.any(Error)
      );
      consoleSpy.mockRestore();
    });

    it('should support custom status code', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const result = createSafeErrorResponse(new Error('User not found'), 'GetUser', 404);

      expect(result.error).toBe('The requested user could not be found.');
      expect(result.status).toBe(404);
      expect(result.errorId).toBeDefined();
      consoleSpy.mockRestore();
    });
  });
});
