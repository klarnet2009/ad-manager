import { NextRequest, NextResponse } from 'next/server';
import { SessionConfig } from '../config/app.config';
import { countRequest, getRateLimitHeaders, type LimiterType } from './api-rate-limiter';
import { getClientIP } from './request';
import { withRequestContext } from './request-context';
import { extractTokenFromCookieValue, verifySessionToken } from './session-token';

/**
 * Whom to count. People behind one proxy or gateway share an address, so a
 * signed-in person is counted by account. Only the claims of a genuine token
 * count: with a forged one a caller could choose a new key for every request.
 */
async function requester(request: NextRequest): Promise<{ account: string } | { address: string }> {
  const cookie = request.cookies.get(SessionConfig.cookieName)?.value;
  if (cookie) {
    try {
      const claims = await verifySessionToken(extractTokenFromCookieValue(cookie));
      if (typeof claims.objectSid === 'string') return { account: claims.objectSid };
      // The local administrator and demo sessions have no SID.
      if (claims.sub) return { account: `${claims.local ? 'local' : 'name'}:${claims.sub.toLowerCase()}` };
    } catch {
      // Not a valid session. The route itself refuses it.
    }
  }
  return { address: getClientIP(request) };
}

export function withRateLimit(
  handler: (request: NextRequest, ...args: any[]) => Promise<NextResponse>,
  limiterType: LimiterType = 'standard'
) {
  return withRequestContext(async (request, ...args) => {
    const result = countRequest(limiterType, await requester(request));
    const response = result.allowed
      ? await handler(request, ...args)
      : NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });

    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(getRateLimitHeaders(result))) {
      headers.set(key, value);
    }
    return new NextResponse(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}
