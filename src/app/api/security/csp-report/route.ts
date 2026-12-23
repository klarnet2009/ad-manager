import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * CSP-violation receiver. Browsers POST a legacy
 * `application/csp-report` payload or a CSP Level 3 `Reporting-Endpoints`
 * batch here whenever a directive is violated. Intentionally unauthenticated
 * (the browser POSTs without credentials) but we cap payload size, swallow
 * all errors, and only log a truncated body to prevent log-flood DoS.
 *
 * Routes under /api/security/* are NOT in proxy.ts `protectedApiPaths`, so
 * the request reaches the handler without a session check.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    if (body.length > 8192) {
      return new NextResponse(null, { status: 413 });
    }
    // Quoted, so that line breaks in a report cannot forge log lines.
    console.warn('[CSP-VIOLATION]', JSON.stringify(body.slice(0, 4096)));
  } catch {
    /* swallow — never throw on a violation report */
  }
  return new NextResponse(null, { status: 204 });
}
