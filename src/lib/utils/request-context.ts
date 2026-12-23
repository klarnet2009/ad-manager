/**
 * Request Context
 *
 * AsyncLocalStorage wrapper that carries per-HTTP-request state through every
 * async boundary inside a Next.js request continuation.
 *
 * Carried fields:
 *   - requestId: the per-request correlation id
 *   - performedBy: the current user as auditActor() names them, the logon name
 *     with the display name in brackets, set once the session is verified. Used by the audit service as a fallback when
 *     a route handler forgets to thread the explicit `performedBy` arg.
 *   - performedByDn: the DN of that user.
 *   - role: the current user's role, when known.
 *   - ipAddress: the client address, for audit records that do not name one.
 *
 * Why this exists:
 *   Server-side log lines emitted from deep inside a service (e.g. the LDAP
 *   connection manager, which lives in a long-lived singleton) otherwise have
 *   no idea which HTTP request triggered them. That makes correlating a
 *   user-visible 502 with the LDAP socket event that caused it nearly
 *   impossible. AsyncLocalStorage lets us attach state around the handler and
 *   read it from any awaited code path without threading parameters through
 *   every service call.
 *
 * Usage:
 *   - `withRateLimit` and `withCSRFValidation` run the route handler in a context;
 *     other handlers use `withRequestContext` themselves.
 *     The proxy cannot do it: the handler does not run inside the proxy call.
 *   - Log sites call `getRequestId()` which returns `'-'` when no request
 *     context is active (e.g. background timers like the LDAP keep-alive).
 *   - Audit-log write boundary calls `getPerformedBy()` to fall back when a
 *     caller passes `'System'` from a non-system context.
 */

import { AsyncLocalStorage } from 'async_hooks';
import type { NextRequest, NextResponse } from 'next/server';
import { clientIpFromHeaders } from './ip-allowlist';

export interface RequestContext {
  requestId: string;
  performedBy?: string;
  performedByDn?: string;
  role?: string;
  ipAddress?: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

/**
 * Returns the request-id of the currently-executing request, or `'-'` when
 * called outside of any request continuation (background timers, startup).
 */
export function getRequestId(): string {
  return requestContext.getStore()?.requestId ?? '-';
}

/**
 * Returns the user that triggered the current request, as auditActor() names
 * them (the logon name with the display name in brackets), or `undefined` when called outside a request continuation or before the session
 * was verified.
 */
export function getPerformedBy(): string | undefined {
  return requestContext.getStore()?.performedBy;
}

/**
 * Returns the role of the user that triggered the current request, or
 * `undefined` when unknown.
 */
export function getCurrentRole(): string | undefined {
  return requestContext.getStore()?.role;
}

/**
 * Run `fn` inside an AsyncLocalStorage scope that exposes the full request
 * context to all downstream awaits. The returned value is whatever `fn` returns.
 */
export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T): T {
  return requestContext.run(ctx, fn);
}

/** Run a route handler with the request ID in context. The context of an outer wrapper is kept. */
export function withRequestContext(
  handler: (request: NextRequest, ...args: any[]) => Promise<NextResponse>
) {
  return async (request: NextRequest, ...args: any[]): Promise<NextResponse> => {
    if (requestContext.getStore()) return handler(request, ...args);
    const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const ipAddress = clientIpFromHeaders(request.headers) ?? undefined;
    return runWithRequestContext({ requestId, ipAddress }, () => handler(request, ...args));
  };
}

/**
 * Wrapper for callers that only need the requestId.
 */
export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return requestContext.run({ requestId }, fn);
}
