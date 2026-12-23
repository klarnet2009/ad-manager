import { NextRequest, NextResponse } from 'next/server';
import { getUserPasskeys } from '@/lib/db/sqlite';
import { checkRateLimitResponse } from '@/lib/utils/rate-limiter';
import { getClientIP } from '@/lib/utils/request';
import { requireSession } from '../session';
import { withRequestContext } from '@/lib/utils/request-context';

export const GET = withRequestContext(async (request: NextRequest) => {
  const clientIP = getClientIP(request);

  // Rate limit: 30 requests per minute per IP
  const rateLimitResponse = checkRateLimitResponse(clientIP, {
    limit: 30,
    windowSec: 60,
    keyPrefix: 'webauthn_passkeys',
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    const session = await requireSession(request);
    if (session instanceof NextResponse) return session;

    const passkeys = session.accountSid
      ? getUserPasskeys(session.accountSid, session.user.samAccountName)
      : [];

    return NextResponse.json({
      passkeys: passkeys.map(p => ({
        id: p.id,
        deviceType: p.credentialDeviceType,
        createdAt: p.createdAt,
        lastUsedAt: p.lastUsedAt,
        transports: p.transports,
        aaguid: p.aaguid,
        providerName: p.providerName,
        // WebAuthn user handle (base64url), needed client-side to call
        // PublicKeyCredential.signalAllAcceptedCredentials when a passkey is removed.
        webAuthnUserId: p.webAuthnUserId,
      }))
    });
  } catch (error: any) {
    console.error('Get Passkeys Error:', error);
    return NextResponse.json({ error: 'Unable to load passkeys' }, { status: 500 });
  }
});
