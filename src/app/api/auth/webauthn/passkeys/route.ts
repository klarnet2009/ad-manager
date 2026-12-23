import { NextRequest, NextResponse } from 'next/server';
import { getUserPasskeys, passkeyRegisteredAt, type PasskeyRecord } from '@/lib/db/sqlite';
import { checkRateLimitResponse } from '@/lib/utils/rate-limiter';
import { getClientIP } from '@/lib/utils/request';
import { requireSession } from '../session';
import { withRequestContext } from '@/lib/utils/request-context';

/** SQLite stores UTC without a zone, which a browser would read as local time. */
const utcTime = (value: string | null) => value && `${value.replace(' ', 'T')}Z`;

/** The same rule as at sign-in. Null when AD did not tell when the password was set. */
function isOutdated(passkey: PasskeyRecord, passwordSetAt: number | undefined): boolean | null {
  if (!passkey.accountSid) return true;
  return passwordSetAt === undefined ? null : !(passwordSetAt <= passkeyRegisteredAt(passkey));
}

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
    // The account tells when the password was set, and with it which passkeys stopped working.
    const session = await requireSession(request, { checkAccount: true });
    if (session instanceof NextResponse) return session;

    const passkeys = session.accountSid
      ? getUserPasskeys(session.accountSid, session.user.samAccountName)
      : [];

    return NextResponse.json({
      passkeys: passkeys.map(p => ({
        id: p.id,
        deviceType: p.credentialDeviceType,
        createdAt: utcTime(p.createdAt),
        lastUsedAt: utcTime(p.lastUsedAt),
        transports: p.transports,
        aaguid: p.aaguid,
        providerName: p.providerName,
        outdated: isOutdated(p, session.passwordSetAt),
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
