import type { NextRequest } from 'next/server';
import { clientIpFromHeaders } from './ip-allowlist';

/**
 * Client IP for rate limits and audit records. See `clientIpFromHeaders` for
 * the trust rules. Never 'unknown', so callers can store it as an address.
 */
export function getClientIP(request: NextRequest): string {
  return clientIpFromHeaders(request.headers) ?? '127.0.0.1';
}
