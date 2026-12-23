import { NextRequest, NextResponse } from 'next/server';
import { authenticate } from '@/lib/services';
import { SessionConfig } from '@/lib/config';
import { checkRateLimit, recordFailedAttempt, recordSuccessfulLogin, undoFailedAttempt, getRateLimitInfo } from '@/lib/utils/rate-limiter';
import { logAuditEvent } from '@/lib/services/audit.service';
import { AuthError } from '@/lib/utils/auth-utils';
import { getClientIP } from '@/lib/utils/request';
import { withRequestContext } from '@/lib/utils/request-context';
import { z } from 'zod';

const loginBodySchema = z.object({
  // Control and line-separator characters would allow forged log lines.
  username: z.string().trim().min(1).max(256).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u),
  password: z.string().min(1).max(512),
});

function tooManyAttempts(message: string, retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    {
      error: `${message} Please try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.`,
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(retryAfterSeconds),
        'X-RateLimit-Limit': '5',
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.ceil(Date.now() / 1000 + retryAfterSeconds)),
      },
    }
  );
}

/**
 * Mask the last octet of an IPv4 address and the trailing segment of an IPv6
 * address so audit records cannot be used to single out a specific client.
 */
function maskIp(ip: string | undefined | null): string | undefined {
  if (!ip) return undefined;
  return ip
    .replace(/(\d+\.\d+\.\d+)\.\d+/, '$1.0')
    .replace(/(?<=:)[0-9a-f:]+$/i, '0');
}

/**
 * Redact email addresses and DN fragments from log output.
 */
function redact(value: unknown): string {
  const s = value instanceof Error ? value.message : String(value);
  return s.replace(/[\w.+-]+@[\w.-]+/g, '[email]').replace(/CN=[^,]+/gi, 'CN=[redacted]');
}

// CSRF exempt: login is the bootstrap — user has no CSRF token yet.
export const POST = withRequestContext(async (request: NextRequest) => {
  const clientIP = getClientIP(request);

  const body = loginBodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json(
      { error: 'Username and password are required' },
      { status: 400 }
    );
  }

  // ── Rate-limit check ──
  // Counted before the password check and with no await in between, so that
  // parallel requests cannot all pass on the same remaining attempt.
  const rateLimit = checkRateLimit(clientIP);
  if (!rateLimit.allowed) {
    return tooManyAttempts('Too many login attempts.', rateLimit.retryAfterSeconds);
  }
  recordFailedAttempt(clientIP);

  try {
    // Counts attempts per account too.
    const { token, ...session } = await authenticate(body.data);

    // Successful auth — clear the attempt counter for the IP
    recordSuccessfulLogin(clientIP);

    // Create response with session cookie. The token stays out of the body,
    // because the cookie is HttpOnly to keep it away from scripts.
    const response = NextResponse.json(session);

    // Add rate limit headers to successful response
    const ipInfo = getRateLimitInfo(clientIP);
    response.headers.set('X-RateLimit-Limit', '5');
    response.headers.set('X-RateLimit-Remaining', String(Math.max(0, 5 - ipInfo.attempts - 1)));
    response.headers.set('X-RateLimit-Reset', String(Math.ceil(Date.now() / 1000 + 86400)));

    // The cookie holds the raw JWT, not a JSON wrapper: only the signature makes
    // claims trustworthy, so every consumer verifies the JWT to recover them.
    response.cookies.set(SessionConfig.cookieName, token, {
      ...SessionConfig.cookieOptions,
      maxAge: SessionConfig.maxAge / 1000, // Convert to seconds
    });

    return response;
  } catch (error) {
    if (error instanceof AuthError) {
      if (error.details.lockedAccount) {
        // Trigger critical audit log for potential brute force
        const maskedIp = maskIp(clientIP);
        await logAuditEvent('account_locked', 'user', error.details.lockedAccount, 'SYSTEM', {
          severity: 'critical',
          success: false,
          ipAddress: maskedIp,
          details: `CRITICAL: Possible brute-force attack detected. Account locked out after multiple failed attempts from IP ${maskedIp}.`,
        }).catch(err => console.error('Failed to write critical audit log:', redact(err)));
      }
      if (error.code === 'locked') {
        return tooManyAttempts('Too many failed login attempts for this account.', error.details.retryAfterSeconds ?? 0);
      }
      if (error.code === 'unavailable') {
        // Nobody can sign in during an outage, so it must not lock the address
        // that the local administrator needs.
        undoFailedAttempt(clientIP);
        return NextResponse.json(
          { error: 'The directory is unavailable. Try again later, or sign in with the local administrator account.' },
          { status: 503 }
        );
      }
    }

    console.error('Login error:', redact(error));
    return NextResponse.json(
      { error: 'Invalid username or password' },
      { status: 401 }
    );
  }
});
