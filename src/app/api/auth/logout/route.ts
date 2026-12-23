import { NextRequest, NextResponse } from 'next/server';
import { decodeJwt } from 'jose';
import { validateSession, logout } from '@/lib/services/auth.service';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import { SessionConfig } from '@/lib/config';
import { getClientIP } from '@/lib/utils/request';
import { withRequestContext } from '@/lib/utils/request-context';
import { validateCSRFFromRequest, getCSRFCookieName } from '@/lib/utils/csrf';

/**
 * Logout is CSRF-checked. We do NOT use the
 * `withCSRFValidation` wrapper because we still want to end the session on a
 * CSRF mismatch (a user should not be stuck logged-in just because their CSRF
 * token rotated). The proxy refuses requests that another site sends, so this
 * does not let one log a user out. The check is performed inline; on failure
 * we revoke the token, clear cookies and return 200 with `{ csrfMismatch:
 * true }` so the client can show "logged out (forced)" without a retry loop.
 *
 * The session cookie value is a raw JWT. A JSON-wrapped value is also
 * decoded, so that such a session can still be ended.
 */
export const POST = withRequestContext(async (request: NextRequest) => {
  const clientIp = getClientIP(request);

  // CSRF validation. On failure we deliberately still end the
  // session below (see header comment).
  const csrfOk = validateCSRFFromRequest(request);

  const sessionCookie = request.cookies.get(SessionConfig.cookieName);
  let user = null;

  // Extract the JWT from the cookie. The value is the JWT itself, or
  // `JSON.stringify({ token, user, expiresAt })`.
  function extractToken(rawValue: string): string | null {
    if (!rawValue) return null;
    // JSON wrapper form.
    try {
      const parsed = JSON.parse(rawValue);
      if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string') {
        return parsed.token;
      }
    } catch {
      // not JSON — assume raw JWT
    }
    // Sanity-check it parses as a JWT before passing to validateSession/logout.
    try {
      decodeJwt(rawValue);
      return rawValue;
    } catch {
      return null;
    }
  }

  // Blacklist token BEFORE clearing cookie to prevent race conditions.
  if (sessionCookie) {
    const token = extractToken(sessionCookie.value);
    if (token) {
      try {
        user = await validateSession(token);
        await logout(token);
      } catch {
        // Invalid/expired token — continue to clear cookie.
      }
    }
  }

  // Log audit event if session was found.
  if (user) {
    const actor = auditActor(user);
    await logAuditEvent(
      'logout',
      'user',
      actor,
      actor,
      {
        performedByDn: user.dn,
        ipAddress: clientIp,
        userAgent: request.headers.get('user-agent') || 'Unknown',
      }
    ).catch(err => console.error('Failed to log audit event:', err));
  }

  const body = csrfOk ? { success: true } : { success: true, csrfMismatch: true };
  const response = NextResponse.json(body);

  // Browsers ignore a deletion of a `__Host-` cookie without the Secure attribute.
  const expired = { ...SessionConfig.cookieOptions, maxAge: 0 };
  response.cookies.set(SessionConfig.cookieName, '', expired);
  // Also clear the CSRF cookie so the next session starts fresh.
  response.cookies.set(getCSRFCookieName(), '', expired);

  // Not "cookies": browsers would also delete those of other applications in the same domain.
  response.headers.set('Clear-Site-Data', '"storage"');

  return response;
});
