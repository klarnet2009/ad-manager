import { jwtVerify, type JWTPayload } from 'jose';

/**
 * Secret key for JWT signing
 * Lazily resolved so the module can load in test/build contexts, but any
 * attempt to actually sign/verify a token will fail loudly unless a strong
 * secret is configured.
 */
let _jwtSecret: Uint8Array | null = null;
export function getJwtSecret(): Uint8Array {
  if (_jwtSecret) return _jwtSecret;
  const s = process.env.NEXTAUTH_SECRET;
  if (
    !s ||
    s.length < 32 ||
    s === 'dev-secret-key-do-not-use-in-production' ||
    s === 'change-me-in-production'
  ) {
    throw new Error(
      'NEXTAUTH_SECRET is missing, too short (<32), or set to a known insecure default. Set a strong secret.'
    );
  }
  _jwtSecret = new TextEncoder().encode(s);
  return _jwtSecret;
}

/**
 * The claims of a token that this app signed; throws for any other. It does not
 * look at revocation or at the account: `readSession` does.
 *
 * Algorithm and issuer are pinned, so a token with another header (alg:'none',
 * alg:'RS256') is not accepted. No clock tolerance: this process also signs the
 * tokens, and a revocation is kept only until the token expires.
 */
export async function verifySessionToken(token: string): Promise<JWTPayload> {
  const { payload } = await jwtVerify(token, getJwtSecret(), {
    algorithms: ['HS256'],
    issuer: 'ad-manager',
  });
  return payload;
}

/**
 * Decode the session-cookie value into a JWT string.
 *
 * The cookie stores the raw JWT. A value of the form
 * `JSON.stringify({ token, user, expiresAt })` is accepted too, and the token
 * is taken from it.
 */
export function extractTokenFromCookieValue(value: string): string {
  if (!value) return '';
  // A JWT has exactly two dots and no leading `{` — cheap reject of JSON.
  if (value[0] !== '{') return value;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string') {
      return parsed.token;
    }
  } catch {
    // Not JSON — fall through and treat raw value as the token.
  }
  return value;
}
