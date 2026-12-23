import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { SessionConfig } from '@/lib/config';
import { parseAllowlist, clientIpFromHeaders, isIpAllowed } from '@/lib/utils/ip-allowlist';
import { redact } from '@/lib/utils/redact';

/**
 * Generate a unique request ID. crypto.randomUUID() is unpredictable and does
 * not collide under bursts. `globalThis.crypto` is available in both Edge and
 * Node runtimes.
 */
function generateRequestId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * `SLOW_REQUEST_MS` env, default 3000ms. Read live (not cached at
 * module load) so it can be tuned without a redeploy in environments that
 * support hot env reloads.
 */
function getSlowRequestThresholdMs(): number {
  const raw = Number(process.env.SLOW_REQUEST_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 3000;
}

/**
 * Log API request with timestamp and request ID.
 *
 * Requests at or above SLOW_REQUEST_MS get an extra `[SLOW]` tag
 * and are logged at `warn` level instead of `log`, so they stand out in the
 * container platform's log viewer and are trivially greppable
 * (`grep '\[SLOW\]'`). This is the full round-trip time as seen by this Edge
 * middleware, close to what the reverse proxy itself measures, so requests that
 * are consistently just under the proxy's timeout help explain intermittent
 * gateway timeouts.
 */
function logRequest(method: string, pathname: string, requestId: string, startTime: number, status?: number) {
  const elapsed = Date.now() - startTime;
  const statusStr = status ? ` ${status}` : '';
  const isSlow = elapsed >= getSlowRequestThresholdMs();
  const line = `[API]${isSlow ? '[SLOW]' : ''} ${redact(method)} ${redact(pathname)}${statusStr} — ${elapsed}ms — req=${requestId}`;
  if (isSlow) {
    console.warn(line);
  } else {
    console.log(line);
  }
}

/**
 * Static security headers configuration. The Content-Security-Policy is built
 * per-request (it carries a unique nonce) and applied in applyHeaders().
 */
const securityHeaders: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // The app opens no cross-origin popups, so `same-origin` gives full isolation
  // from any opener window.
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  // Permissions-Policy includes defense-in-depth opt-outs for Privacy Sandbox
  // surfaces (Attribution Reporting, Browsing Topics, FLoC interest cohort):
  // zero cost, and the browser never activates them on this origin.
  'Permissions-Policy':
    'camera=(), geolocation=(), microphone=(), accelerometer=(), gyroscope=(), magnetometer=(), payment=(), usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self), attribution-reporting=(), browsing-topics=(), interest-cohort=()',
};

/**
 * Build a per-request Content-Security-Policy. In development we keep
 * 'unsafe-inline' 'unsafe-eval' because Next.js dev/HMR injects inline scripts
 * and needs eval; in production we use a nonce + 'strict-dynamic' so only
 * scripts Next.js itself bootstraps (which inherit the nonce) can execute.
 */
function buildCsp(nonce: string): string {
  const isProd = process.env.NODE_ENV === 'production';
  const scriptSrc = isProd
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
  // Inline styles are allowed because React components set style attributes
  // (like style={{ width: '10%' }}), and CSS injection does not by itself run
  // scripts. Dev and production both use style-src 'self' 'unsafe-inline'.
  const styleSrc = "style-src 'self' 'unsafe-inline'";
  // img-src has no `blob:` because the app has no blob: image sources.
  // `upgrade-insecure-requests` and `report-uri` are added, so violations
  // surface in logs via the dedicated receiver.
  return [
    "default-src 'self'",
    scriptSrc,
    styleSrc,
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
    'report-uri /api/security/csp-report',
  ].join('; ') + ';';
}

/**
 * Apply security headers, the per-request CSP, and the request ID to any response.
 */
function applyHeaders(response: NextResponse, requestId: string, csp: string): NextResponse {
  response.headers.set('X-Request-ID', requestId);
  response.headers.set('Content-Security-Policy', csp);
  for (const [key, value] of Object.entries(securityHeaders)) {
    response.headers.set(key, value);
  }
  return response;
}

// Paths always reachable regardless of the IP allowlist. `/api/health` is the
// container platform's liveness probe and originates from inside the container
// (localhost) — blocking it would make the orchestrator restart a perfectly
// healthy container. `/api/security/csp-report` is a fire-and-forget browser
// beacon with no sensitive surface.
const IP_FILTER_EXEMPT_PATHS = ['/api/health', '/api/security/csp-report'];

/**
 * IP allowlist gate (opt-in via `IP_ALLOWLIST`). When the env var is set to a
 * comma-separated list of CIDRs / IPs (e.g. "192.168.10.0/24,10.0.0.0/8"),
 * only clients whose IP falls inside one of them may reach the
 * app; everyone else gets a flat 403 at the edge, before auth or any route
 * handler runs. Empty/unset → feature disabled (allow all), so existing
 * deployments are unaffected until an operator opts in.
 *
 * The exempt paths above are always allowed so the container's own health
 * probe can never be locked out.
 *
 * Returns a 403 NextResponse when the request should be blocked, or null when
 * it may proceed.
 */
function ipAllowlistBlock(request: NextRequest, pathname: string, requestId: string): NextResponse | null {
  const allowlist = parseAllowlist(process.env.IP_ALLOWLIST);
  if (allowlist.length === 0) return null; // feature off
  if (IP_FILTER_EXEMPT_PATHS.some((p) => pathname.startsWith(p))) return null;

  const clientIp = clientIpFromHeaders(request.headers);
  if (clientIp !== null && isIpAllowed(clientIp, allowlist)) return null;

  console.warn(`[IP-FILTER] blocked ip=${clientIp ?? 'unknown'} path=${redact(pathname)} req=${requestId}`);
  return new NextResponse('Access denied', {
    status: 403,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

// Paths that require authentication
const protectedPaths = ['/dashboard'];

// API paths that require authentication (exclude auth endpoints)
const protectedApiPaths = [
  '/api/users',
  '/api/groups',
  '/api/ous',
  '/api/computers',
  '/api/audit',
  '/api/domains',
  '/api/dashboard',
  '/api/diagnostics',
];

export function proxy(request: NextRequest) {
  const startTime = Date.now();
  const incomingId = request.headers.get('x-request-id') ?? '';
  // The ID goes into log lines, so accept only what a proxy would generate.
  const requestId = /^[A-Za-z0-9-]{1,64}$/.test(incomingId) ? incomingId : generateRequestId();
  const { pathname } = request.nextUrl;
  const method = request.method;

  // Per-request nonce for the CSP. Next.js automatically applies this nonce to
  // its own bootstrap/hydration <script> tags when it is forwarded on the
  // request headers (see x-nonce below) and present in the CSP header.
  const nonce = Buffer.from(globalThis.crypto.randomUUID()).toString('base64');
  const csp = buildCsp(nonce);

  // IP allowlist — the earliest possible gate. When IP_ALLOWLIST is configured,
  // requests from outside the trusted subnet(s) are refused here, before auth,
  // LDAP, or any route handler runs.
  const ipBlock = ipAllowlistBlock(request, pathname, requestId);
  if (ipBlock) {
    if (pathname.startsWith('/api/')) {
      logRequest(method, pathname, requestId, startTime, 403);
    }
    return applyHeaders(ipBlock, requestId, csp);
  }

  // Only the app's own pages may send changing requests; clients and proxies that
  // leave this header out still pass. Browsers send CSP reports by themselves, so
  // that path is exempt.
  const site = request.headers.get('sec-fetch-site');
  if (
    site && site !== 'same-origin' && site !== 'none' &&
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    pathname !== '/api/security/csp-report'
  ) {
    logRequest(method, pathname, requestId, startTime, 403);
    return applyHeaders(NextResponse.json({ error: 'Cross-site request refused' }, { status: 403 }), requestId, csp);
  }

  // Build a NextResponse.next() that forwards the nonce on the request headers
  // so Next can pick it up for the rendered page.
  const nextWithNonce = () => {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-nonce', nonce);
    // withRateLimit puts this ID into the log lines of the request.
    requestHeaders.set('x-request-id', requestId);
    // Next.js extracts the nonce from the request's CSP header and applies it to
    // its own bootstrap/hydration <script> tags. Without this, production
    // 'strict-dynamic' + nonce would block Next's own scripts and break the app.
    requestHeaders.set('Content-Security-Policy', csp);
    return NextResponse.next({ request: { headers: requestHeaders } });
  };

  if (pathname.startsWith('/api/')) {
    console.log(`[API] ${redact(method)} ${redact(pathname)} — req=${requestId}`);
  }
  const isSetupPath = pathname.startsWith('/setup');
  const isSetupApiPath = pathname.startsWith('/api/setup');
  const hasLdapConfig = !!process.env.LDAP_URL;

  // If LDAP is not configured...
  if (!hasLdapConfig) {
    // The health probe must not depend on the setup state.
    if (isSetupPath || isSetupApiPath || pathname === '/api/health') {
      return applyHeaders(nextWithNonce(), requestId, csp);
    }
    return applyHeaders(NextResponse.redirect(new URL('/setup', request.url)), requestId, csp);
  }

  // If LDAP IS configured but user tries to access setup...
  // Escape hatch: allow opt-in reconfigure access via ?reconfigure=1.
  // This only exposes the form — actual config-mutation safety is enforced
  // server-side by api/setup/route.ts requiring SETUP_TOKEN when LDAP_URL is set.
  const isReconfigure = new URL(request.url).searchParams.get('reconfigure') === '1';
  if (hasLdapConfig && isSetupPath && !isReconfigure) {
    return applyHeaders(NextResponse.redirect(new URL('/login', request.url)), requestId, csp);
  }

  const session = request.cookies.get(SessionConfig.cookieName);
  const isProtectedPath = protectedPaths.some(path => pathname.startsWith(path));
  const isProtectedApiPath = protectedApiPaths.some(path => pathname.startsWith(path));

  // Redirect to login if trying to access protected route without session
  if ((isProtectedPath || isProtectedApiPath) && !session) {
    if (isProtectedApiPath) {
      return applyHeaders(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }), requestId, csp);
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return applyHeaders(NextResponse.redirect(loginUrl), requestId, csp);
  }

  // The start page itself only leads to /login.
  if (pathname === '/' && session) {
    return applyHeaders(NextResponse.redirect(new URL('/dashboard', request.url)), requestId, csp);
  }

  // /login stays reachable with a session cookie: the cookie is not verified
  // here, and a redirect would trap a browser that holds an expired one.
  const result = applyHeaders(nextWithNonce(), requestId, csp);
  if (pathname.startsWith('/api/')) {
    logRequest(method, pathname, requestId, startTime);
  }
  return result;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|public/).*)',
  ],
};
