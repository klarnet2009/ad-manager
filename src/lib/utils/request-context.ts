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
import { NextResponse, type NextRequest } from 'next/server';
import { codeForStatus } from './error-code';
import { clientIpFromHeaders } from './ip-allowlist';
import { redact } from './redact';

export interface RequestContext {
  requestId: string;
  performedBy?: string;
  performedByDn?: string;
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
 * Run `fn` inside an AsyncLocalStorage scope that exposes the full request
 * context to all downstream awaits. The returned value is whatever `fn` returns.
 */
export function runWithRequestContext<T>(ctx: RequestContext, fn: () => T): T {
  return requestContext.run(ctx, fn);
}

/**
 * `SLOW_REQUEST_MS` env, default 3000ms. Read live, because the setup wizard and
 * tests change the environment of the running process.
 */
function getSlowRequestThresholdMs(): number {
  const raw = Number(process.env.SLOW_REQUEST_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 3000;
}

/** One line for each API request, with the time that the handler really took. */
export function logRequest(method: string, pathname: string, status: number, elapsedMs: number, requestId: string, actor?: string): void {
  const isSlow = elapsedMs >= getSlowRequestThresholdMs();
  // Quoted, because a display name can hold line breaks.
  const by = actor ? ` — user=${JSON.stringify(redact(actor))}` : '';
  const line = `[API]${isSlow ? '[SLOW]' : ''} ${redact(method)} ${redact(pathname)} ${status} — ${Math.round(elapsedMs)}ms — req=${requestId}${by}`;
  if (isSlow) console.warn(line);
  else console.log(line);
}

/** Every error answer names a code for programs and the request ID that the server log has. */
async function completeError(response: NextResponse, requestId: string): Promise<NextResponse> {
  if (response.status < 400 || !response.headers.get('content-type')?.includes('application/json')) return response;
  const body: unknown = await response.clone().json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response;
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  return NextResponse.json({ code: codeForStatus(response.status), requestId, ...body }, { status: response.status, headers });
}

/**
 * Run a route handler with the request ID in context, log the request and
 * complete its error answer. The context of an outer wrapper is kept.
 */
export function withRequestContext(
  handler: (request: NextRequest, ...args: any[]) => Promise<NextResponse>
) {
  return async (request: NextRequest, ...args: any[]): Promise<NextResponse> => {
    if (requestContext.getStore()) return handler(request, ...args);
    const requestId = request.headers.get('x-request-id') ?? crypto.randomUUID();
    const ctx: RequestContext = { requestId, ipAddress: clientIpFromHeaders(request.headers) ?? undefined };
    const start = performance.now();
    let status = 500;
    try {
      const response = await runWithRequestContext(ctx, () => handler(request, ...args));
      status = response.status;
      return await completeError(response, requestId);
    } finally {
      logRequest(request.method, new URL(request.url).pathname, status, performance.now() - start, requestId, ctx.performedBy);
    }
  };
}
