import { NextResponse } from 'next/server';
import { generateCSRFToken, getCSRFCookieName } from '@/lib/utils/csrf';

// CSRF exempt: issues the CSRF token (GET only — withCSRFValidation would short-circuit anyway).
//
// The cookie uses the `__Host-` prefix (see src/lib/utils/csrf.ts).
// Browsers enforce that `__Host-` cookies set `Secure`, `Path=/`, and NO
// `Domain` attribute — so those three attributes are unconditional here
// (`secure` does not depend on NODE_ENV). Local dev over plain
// HTTP will not receive the cookie; run dev over HTTPS or front the dev
// server with a TLS-terminating proxy.
//
// This is a textbook Double-Submit-Cookie pattern.
//   - The token is delivered TWICE on the response: once as an `httpOnly`
//     `__Host-csrf-token` cookie (browser-managed, not JS-readable, sent
//     automatically on subsequent same-site requests), and once in the JSON
//     body so the client-side csrfFetch helper can memorize it.
//   - On every state-changing request the client echoes the memorized value
//     in the `x-csrf-token` header. validateCSRFFromRequest() then verifies
//     that the cookie matches the header (constant-time) AND that the token
//     HMAC signature is valid.
//   - Keeping the cookie httpOnly removes the easy XSS pivot (a script can't
//     read the token); the client must explicitly receive it via this JSON
//     body once per session. Combined with `__Host-` integrity rules this
//     defeats both subdomain takeover and stolen-cookie replay-across-origin.
export async function GET() {
  const token = generateCSRFToken();
  const response = NextResponse.json({ token, csrfToken: token });

  response.cookies.set(getCSRFCookieName(), token, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    // Intentionally no `domain` — required by the `__Host-` prefix.
    maxAge: 60 * 60 * 24, // 24 hours
  });

  return response;
}
