/**
 * CSRF Token Generation and Validation
 * Implements Double Submit Cookie pattern for CSRF protection
 */

import { randomUUID, createHmac, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getClientIP } from './request';
import { withRequestContext } from './request-context';

function csrfSecret(): string {
  return process.env.CSRF_SECRET || process.env.NEXTAUTH_SECRET || 'csrf-dev-secret';
}
// The `__Host-` prefix is a browser-enforced integrity guarantee: the
// cookie must be Secure, Path=/, and have no Domain attribute. The browser
// will refuse to accept a `__Host-` cookie that violates these rules, which
// stops any subdomain or non-HTTPS origin from overwriting it.
const COOKIE_NAME = '__Host-csrf-token';
const HEADER_NAME = 'x-csrf-token';

/**
 * Generate a cryptographically secure CSRF token
 */
export function generateCSRFToken(): string {
  const token = randomUUID();
  const timestamp = Date.now().toString(36);
  const signature = createHmac('sha256', csrfSecret())
    .update(`${token}:${timestamp}`)
    .digest('hex');

  return `${token}:${timestamp}:${signature}`;
}

/**
 * Validate a CSRF token
 */
export function validateCSRFToken(token: string | null): boolean {
  if (!token) return false;

  const parts = token.split(':');
  if (parts.length !== 3) return false;

  const [rawToken, timestamp, providedSignature] = parts;

  // Check token age (max 24 hours)
  const tokenAge = Date.now() - parseInt(timestamp, 36);
  if (tokenAge > 24 * 60 * 60 * 1000) return false;

  // Verify signature
  const expectedSignature = createHmac('sha256', csrfSecret())
    .update(`${rawToken}:${timestamp}`)
    .digest('hex');

  // Use timing-safe comparison
  try {
    const a = Buffer.from(providedSignature, 'hex');
    const b = Buffer.from(expectedSignature, 'hex');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Get cookie name for CSRF token
 */
export function getCSRFCookieName(): string {
  return COOKIE_NAME;
}

/**
 * Get header name for CSRF token
 */
export function getCSRFHeaderName(): string {
  return HEADER_NAME;
}

/**
 * Extract CSRF token from request headers
 */
export function extractCSRFToken(headers: Headers): string | null {
  return headers.get(HEADER_NAME);
}

/**
 * Create a CSRF validation error response
 */
export function createCSRFErrorResponse(): NextResponse {
  return NextResponse.json(
    { error: 'Invalid or missing CSRF token' },
    { status: 403 }
  );
}

/**
 * Validate CSRF token from request
 * Returns true if valid, false otherwise
 */
export function validateCSRFFromRequest(request: NextRequest): boolean {
  // Extract token from header
  const token = extractCSRFToken(request.headers);
  if (!token) return false;

  // Extract token from cookie
  const cookieToken = request.cookies.get(getCSRFCookieName())?.value;
  if (!cookieToken) return false;

  // Timing-safe double-submit compare. Naive `===` leaks the token byte-by-byte
  // through string comparison early-out timing. Length check first (cheap),
  // then constant-time equality.
  try {
    const a = Buffer.from(token);
    const b = Buffer.from(cookieToken);
    if (a.length !== b.length) return false;
    if (!timingSafeEqual(a, b)) return false;
  } catch {
    return false;
  }

  // Validate the token
  return validateCSRFToken(token);
}

/**
 * Middleware wrapper for CSRF validation on state-changing operations
 * Use this for POST, PUT, DELETE, PATCH handlers
 */
export function withCSRFValidation(
  handler: (request: NextRequest, ...args: any[]) => Promise<NextResponse>
) {
  return withRequestContext(async (request, ...args) => {
    // Only validate for state-changing methods
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      return handler(request, ...args);
    }

    if (!validateCSRFFromRequest(request)) {
      console.warn('[CSRF] Invalid CSRF token from:', getClientIP(request));
      return createCSRFErrorResponse();
    }

    return handler(request, ...args);
  });
}

/**
 * Convenience alias for withCSRFValidation.
 */
export const withCSRF = withCSRFValidation;
export const CSRF_HEADER = HEADER_NAME;
export const CSRF_COOKIE_NAME = COOKIE_NAME;
