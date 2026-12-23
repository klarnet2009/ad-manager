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
    const decoded = decodeURIComponent(raw);
    const u = new URL(decoded, 'http://placeholder.invalid');
    if (u.origin !== 'http://placeholder.invalid') return '/dashboard';
    // "/.//host" parses as same-origin but leaves a protocol-relative "//host" path.
    if (!u.pathname.startsWith('/') || u.pathname.startsWith('//')) return '/dashboard';
    if (u.pathname === '/login' || u.pathname.startsWith('/login/')) return '/dashboard';
    if (u.pathname === '/setup' || u.pathname.startsWith('/setup/')) return '/dashboard';
    if (/[\\]/.test(u.pathname)) return '/dashboard';
    return u.pathname + u.search;
  } catch {
    return '/dashboard';
  }
}
