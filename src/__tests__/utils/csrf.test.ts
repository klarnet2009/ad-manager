import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import {
  generateCSRFToken,
  validateCSRFToken,
  getCSRFCookieName,
  getCSRFHeaderName,
  extractCSRFToken,
  validateCSRFFromRequest,
  withCSRFValidation,
  withCSRF,
  CSRF_HEADER,
  CSRF_COOKIE_NAME,
} from '@/lib/utils/csrf';

describe('CSRF Utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateCSRFToken', () => {
    it('should generate a token with correct format', () => {
      const token = generateCSRFToken();
      const parts = token.split(':');
      expect(parts).toHaveLength(3);
      // Token should be a UUID format
      expect(parts[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    });

    it('should generate tokens with timestamp and signature', () => {
      const token = generateCSRFToken();
      const [, timestamp, signature] = token.split(':');
      expect(timestamp).toBeTruthy();
      expect(signature).toBeTruthy();
      expect(signature.length).toBe(64); // SHA256 hex
    });
  });

  describe('validateCSRFToken', () => {
    it('should return false for null token', () => {
      const result = validateCSRFToken(null);
      expect(result).toBe(false);
    });

    it('should return false for invalid format', () => {
      const result = validateCSRFToken('invalid-token');
      expect(result).toBe(false);
    });

    it('should return false for token with wrong number of parts', () => {
      const result = validateCSRFToken('part1:part2');
      expect(result).toBe(false);
    });

    it('should validate a correctly generated token', () => {
      const token = generateCSRFToken();
      const result = validateCSRFToken(token);
      expect(result).toBe(true);
    });

    it('should return false for tampered token', () => {
      const token = generateCSRFToken();
      const parts = token.split(':');
      // Tamper with the signature ensuring the character is actually changed
      const lastChar = parts[2].slice(-1);
      parts[2] = parts[2].slice(0, -1) + (lastChar === '0' ? '1' : '0');
      const tamperedToken = parts.join(':');
      const result = validateCSRFToken(tamperedToken);
      expect(result).toBe(false);
    });
  });

  describe('getCSRFCookieName and getCSRFHeaderName', () => {
    it('should return the correct cookie name', () => {
      const result = getCSRFCookieName();
      expect(result).toBe('__Host-csrf-token');
      expect(CSRF_COOKIE_NAME).toBe('__Host-csrf-token');
    });

    it('should return the correct header name', () => {
      const result = getCSRFHeaderName();
      expect(result).toBe('x-csrf-token');
      expect(CSRF_HEADER).toBe('x-csrf-token');
    });
  });

  describe('extractCSRFToken', () => {
    it('should extract token from headers', () => {
      const headers = new Headers();
      headers.set('x-csrf-token', 'test-token');
      const result = extractCSRFToken(headers);
      expect(result).toBe('test-token');
    });

    it('should return null when header is missing', () => {
      const headers = new Headers();
      const result = extractCSRFToken(headers);
      expect(result).toBeNull();
    });
  });

  describe('validateCSRFFromRequest', () => {
    it('should return true when header and cookie match a valid token', () => {
      const token = generateCSRFToken();
      const request = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        headers: {
          'x-csrf-token': token,
          Cookie: `__Host-csrf-token=${token}`,
        },
      });

      expect(validateCSRFFromRequest(request)).toBe(true);
    });

    it('should return false when header token mismatches cookie token', () => {
      const token1 = generateCSRFToken();
      const token2 = generateCSRFToken();
      const request = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        headers: {
          'x-csrf-token': token1,
          Cookie: `__Host-csrf-token=${token2}`,
        },
      });

      expect(validateCSRFFromRequest(request)).toBe(false);
    });

    it('should return false when header is missing', () => {
      const token = generateCSRFToken();
      const request = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        headers: {
          Cookie: `__Host-csrf-token=${token}`,
        },
      });

      expect(validateCSRFFromRequest(request)).toBe(false);
    });

    it('should return false when cookie is missing', () => {
      const token = generateCSRFToken();
      const request = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        headers: {
          'x-csrf-token': token,
        },
      });

      expect(validateCSRFFromRequest(request)).toBe(false);
    });
  });

  describe('withCSRFValidation / withCSRF Middleware', () => {
    const mockHandler = vi.fn(async () => NextResponse.json({ success: true }));

    it('bypasses CSRF checks for GET requests', async () => {
      const wrapped = withCSRFValidation(mockHandler);
      const req = new NextRequest('http://localhost:3000/api/users', { method: 'GET' });

      const res = await wrapped(req);
      expect(res.status).toBe(200);
      expect(mockHandler).toHaveBeenCalled();
    });

    it('rejects mutating requests missing CSRF token with 403', async () => {
      const wrapped = withCSRF(mockHandler);
      const req = new NextRequest('http://localhost:3000/api/users', { method: 'POST' });

      const res = await wrapped(req);
      expect(res.status).toBe(403);
    });

    it('allows mutating requests with matching valid CSRF token', async () => {
      const wrapped = withCSRF(mockHandler);
      const token = generateCSRFToken();
      const req = new NextRequest('http://localhost:3000/api/users', {
        method: 'POST',
        headers: {
          'x-csrf-token': token,
          Cookie: `__Host-csrf-token=${token}`,
        },
      });

      const res = await wrapped(req);
      expect(res.status).toBe(200);
    });
  });
});
