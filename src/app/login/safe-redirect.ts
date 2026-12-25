const HERE = 'http://placeholder.invalid';

function isOwnPage(url: URL): boolean {
  const { origin, pathname } = url;
  // "/.//host" parses as same-origin but leaves a protocol-relative "//host" path.
  if (origin !== HERE || !pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('\\')) return false;
  return !/^\/(login|setup)(\/|$)/.test(pathname);
}

// Post-login navigation honors a `?redirect=` query so deep
// links (set by the auth proxy on session-expiry) survive re-auth. The target
// is validated via the `URL` constructor (not string prefix checks) to defeat
// encoded-variant tricks (`/%2f%2fevil.com`, `/%5cevil.com`, `\evil.com`,
// `javascript:`, `data:`, protocol-relative `//evil.com`, etc.). Only
// same-origin pathnames are allowed, and we never bounce back to /login or
// /setup.
export function safeRedirect(raw: string | null): string {
  if (!raw) return '/dashboard';
  try {
    const url = new URL(raw, HERE);
    // The query keeps its encoding, because a DN in it may hold & and %. Only the path is decoded, and only for the check.
    if (!isOwnPage(url) || !isOwnPage(new URL(decodeURIComponent(url.pathname), HERE))) return '/dashboard';
    return url.pathname + url.search;
  } catch {
    return '/dashboard';
  }
}
