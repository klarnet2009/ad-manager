import { NextRequest, NextResponse } from 'next/server';
import { readSession, refreshSession, extractTokenFromCookieValue } from '@/lib/services/auth.service';
import { SessionConfig } from '@/lib/config';
import { AuthError } from '@/lib/utils/auth-utils';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { withRequestContext } from '@/lib/utils/request-context';

export const GET = withRequestContext(async (request: NextRequest) => {
  const sessionCookie = request.cookies.get(SessionConfig.cookieName);

  if (!sessionCookie) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  try {
    // The cookie holds the raw JWT; the helper also accepts the
    // JSON `{token,user}` form.
    const token = extractTokenFromCookieValue(sessionCookie.value);
    const session = await readSession(token);

    if (!session) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    return NextResponse.json({
      user: session.user,
      expiresAt: new Date((session.claims.exp ?? 0) * 1000).toISOString(),
    });
  } catch (error) {
    console.error('Session validation error:', error);
    return NextResponse.json({ user: null }, { status: 401 });
  }
});

export const POST = withCSRFValidation(async (request: NextRequest) => {
  const sessionCookie = request.cookies.get(SessionConfig.cookieName);

  if (!sessionCookie) {
    return NextResponse.json({ error: 'No active session' }, { status: 401 });
  }

  try {
    const token = extractTokenFromCookieValue(sessionCookie.value);
    const refreshResult = await refreshSession(token);

    if (!refreshResult) {
      return NextResponse.json({ error: 'Session expired' }, { status: 401 });
    }

    const response = NextResponse.json({
      success: true,
      user: refreshResult.user,
      expiresAt: refreshResult.expiresAt.toISOString(),
    });

    response.cookies.set(SessionConfig.cookieName, refreshResult.token, {
      ...SessionConfig.cookieOptions,
      expires: refreshResult.expiresAt,
    });

    return response;
  } catch (error) {
    if (error instanceof AuthError && error.code === 'unavailable') {
      return NextResponse.json({ error: 'The directory is unavailable. Try again.' }, { status: 503 });
    }
    console.error('Session refresh error:', error);
    return NextResponse.json({ error: 'Failed to refresh session' }, { status: 500 });
  }
});
