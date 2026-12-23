import { NextRequest, NextResponse } from 'next/server';
import { standardLimiter, searchLimiter, mutationLimiter, getRateLimitHeaders } from './api-rate-limiter';
import { getClientIP } from './request';
import { withRequestContext } from './request-context';

export function withRateLimit(
  handler: (request: NextRequest, ...args: any[]) => Promise<NextResponse>,
  limiterType: 'standard' | 'search' | 'mutation' = 'standard'
) {
  return async (request: NextRequest, ...args: any[]) => {
    // Get client identifier
    const clientIp = getClientIP(request);
    const limiter = 
      limiterType === 'search' ? searchLimiter :
      limiterType === 'mutation' ? mutationLimiter :
      standardLimiter;

    const result = limiter(clientIp);

    if (!result.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        { 
          status: 429, 
          headers: getRateLimitHeaders(result),
        }
      );
    }

    const response = await withRequestContext(handler)(request, ...args);
    
    // Add rate limit headers to responses
    const headers = new Headers(response.headers);
    for (const [key, value] of Object.entries(getRateLimitHeaders(result))) {
      headers.set(key, value);
    }

    return new NextResponse(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}
