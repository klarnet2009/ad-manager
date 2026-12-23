import { NextRequest, NextResponse } from 'next/server';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { getRpId } from '@/lib/config/webauthn';
import { saveChallenge } from '@/lib/db/sqlite';
import { checkRateLimitResponse } from '@/lib/utils/rate-limiter';
import { getClientIP } from '@/lib/utils/request';
import crypto from 'crypto';
import { withRequestContext } from '@/lib/utils/request-context';

// CSRF exempt: pre-auth endpoint — caller has no session/CSRF token yet.
export const POST = withRequestContext(async (request: NextRequest) => {
  const clientIP = getClientIP(request);

  // Rate limit: 20 authentication requests per minute per IP
  const rateLimitResponse = checkRateLimitResponse(clientIP, {
    limit: 20,
    windowSec: 60,
    keyPrefix: 'webauthn_auth',
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const rpID = getRpId(request, request.url);

    // We don't necessarily know the user yet if they use a Discoverable Credential (Passkey).
    // The browser will prompt them to choose an account natively.
    // The passkey replaces the password, so the device must check the person (PIN or biometrics).
    const userVerification = 'required' as const;
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification,
    });

    // 3. Save challenge with IP binding
    // We don't have a userId yet, so use the challenge itself or a random session as the key
    // Persist the requested UV level so the verify route can enforce the same.
    const userAgent = request.headers.get('user-agent') || undefined;
    const sessionId = crypto.randomUUID();
    saveChallenge(`auth_${sessionId}`, options.challenge, undefined, clientIP, userVerification, undefined, userAgent);

    // Attach sessionId to the response so the client can send it back during verification
    return NextResponse.json({ options, sessionId });
  } catch (error: any) {
    console.error('Authentication Options Error:', error);
    return NextResponse.json({ error: 'Unable to start passkey sign-in' }, { status: 500 });
  }
});
