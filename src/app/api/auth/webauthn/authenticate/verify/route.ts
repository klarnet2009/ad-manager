import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { getRpId, getExpectedOrigin } from '@/lib/config/webauthn';
import { getChallenge, clearChallenge, getPasskeyById, passkeyRegisteredAt, updatePasskeyCounter, validateChallengeIP } from '@/lib/db/sqlite';
import { authenticateWithoutPassword } from '@/lib/services/auth.service';
import { checkRateLimitResponse } from '@/lib/utils/rate-limiter';
import { getClientIP } from '@/lib/utils/request';
import { withRequestContext } from '@/lib/utils/request-context';
import { AuthError } from '@/lib/utils/auth-utils';
import { SessionConfig } from '@/lib/config';
import { cookies } from 'next/headers';

// CSRF exempt: pre-auth endpoint that completes login — caller has no CSRF token yet.
export const POST = withRequestContext(async (request: NextRequest) => {
  const clientIP = getClientIP(request);

  // Rate limit: 20 verification attempts per minute per IP
  const rateLimitResponse = checkRateLimitResponse(clientIP, {
    limit: 20,
    windowSec: 60,
    keyPrefix: 'webauthn_auth_verify',
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  let challengeKey: string | null = null;
  try {
    const body = await request.json();
    const { response: authResponse, sessionId } = body;

    // 1. Retrieve the challenge
    challengeKey = `auth_${sessionId}`;
    const challengeData = getChallenge(challengeKey);
    if (!challengeData) {
      return NextResponse.json({ error: 'Challenge expired or not found' }, { status: 400 });
    }

    // 1b. Validate IP address matches
    if (!validateChallengeIP(challengeKey, clientIP)) {
      clearChallenge(challengeKey);
      return NextResponse.json({ error: 'Challenge IP mismatch' }, { status: 400 });
    }

    // 2. Look up the credential in our database
    const passkey = getPasskeyById(authResponse.id);
    if (!passkey) {
      clearChallenge(challengeKey);
      return NextResponse.json({ error: 'Credential not found' }, { status: 404 });
    }

    // 3. Verify the response
    const rpID = getRpId(request, request.url);
    const expectedOrigin = getExpectedOrigin(request, request.url);

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: authResponse,
        expectedChallenge: challengeData.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        credential: {
          id: passkey.id,
          publicKey: new Uint8Array(passkey.credentialPublicKey),
          counter: passkey.counter,
          transports: passkey.transports ? JSON.parse(passkey.transports) : undefined,
        },
        requireUserVerification: true,
      });
    } catch (error: any) {
      console.error('Authentication verification failed:', error);
      clearChallenge(challengeKey);
      return NextResponse.json({ error: 'Passkey verification failed' }, { status: 400 });
    }

    const { verified, authenticationInfo } = verification;

    if (verified && authenticationInfo) {
      // 4. Update the counter
      updatePasskeyCounter(passkey.id, authenticationInfo.newCounter);
      clearChallenge(challengeKey);

      if (!passkey.accountSid) {
        return NextResponse.json(
          { error: 'This passkey was registered with an older version. Sign in with your password and register it again.' },
          { status: 401 },
        );
      }

      // 5. Authenticate with AD and issue a token
      try {
        const loginResult = await authenticateWithoutPassword(passkey.accountSid, passkeyRegisteredAt(passkey));

        // 6. Set session cookie
        // The cookie stores the raw JWT only — see
        // login/route.ts. The user object is recovered
        // from JWT claims, never from the cookie body.
        const cookieStore = await cookies();

        cookieStore.set(SessionConfig.cookieName, loginResult.token, {
          ...SessionConfig.cookieOptions,
          expires: loginResult.expiresAt,
        });

        return NextResponse.json({
          verified: true,
          user: loginResult.user,
        });
      } catch (authError: any) {
        console.error('AD Authentication after WebAuthn failed:', authError);
        if (authError instanceof AuthError && authError.code === 'unavailable') {
          return NextResponse.json({ error: 'The directory is unavailable. Try again later.' }, { status: 503 });
        }
        if (authError instanceof AuthError && authError.code === 'outdated') {
          return NextResponse.json(
            {
              error: 'This passkey can no longer be used. Sign in with your password, then register the passkey again on the Passkeys page.',
              code: 'passkey_outdated',
            },
            { status: 401 },
          );
        }
        return NextResponse.json({ error: 'Sign in failed' }, { status: 401 });
      }
    }

    clearChallenge(challengeKey);
    return NextResponse.json({ error: 'Verification failed' }, { status: 400 });
  } catch (error: any) {
    if (challengeKey) {
      clearChallenge(challengeKey);
    }
    console.error('Authentication Verify Error:', error);
    return NextResponse.json({ error: 'Unable to complete passkey sign-in' }, { status: 500 });
  }
});
