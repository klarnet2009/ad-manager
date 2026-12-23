import { NextRequest, NextResponse } from 'next/server';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import { getRpId, rpName } from '@/lib/config/webauthn';
import { saveChallenge, getUserPasskeys, passkeyRegisteredAt } from '@/lib/db/sqlite';
import { checkRateLimitResponse } from '@/lib/utils/rate-limiter';
import { getClientIP } from '@/lib/utils/request';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { RolePermissions } from '@/lib/config';
import { hasPermission, forbiddenResponse } from '@/lib/utils/rbac';
import { directoryUnavailable, passkeysNeedDirectorySession, requireSession } from '../../session';
import crypto from 'crypto';

// Post-auth: requires an active session, so CSRF is enforced.
export const POST = withCSRFValidation(async (request: NextRequest) => {
  const clientIP = getClientIP(request);

  // Rate limit: 10 registration requests per minute per IP
  const rateLimitResponse = checkRateLimitResponse(clientIP, {
    limit: 10,
    windowSec: 60,
    keyPrefix: 'webauthn_reg',
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    // 1. Verify user is logged in
    const session = await requireSession(request);
    if (session instanceof NextResponse) return session;
    const { user, token, accountSid, passwordSetAt, signedInAt } = session;

    // Passkey registration needs canManagePasskeys, so a read_only session
    // cannot enrol a new sign-in factor.
    if (!hasPermission(user, 'canManagePasskeys' as keyof typeof RolePermissions.admin)) {
      return forbiddenResponse('You do not have permission to register a passkey');
    }
    if (!accountSid) return passkeysNeedDirectorySession();
    if (passwordSetAt === undefined) return directoryUnavailable();
    // No clock margin here, unlike for the session: a passkey stays valid until the next password change.
    if (!(passwordSetAt <= signedInAt)) return passkeysNeedDirectorySession(passwordSetAt);

    // 2. Generate typical options
    const rpID = getRpId(request, request.url);
    // A passkey without a stored SID or older than the password cannot sign in, so its device may be registered again.
    const userPasskeys = getUserPasskeys(accountSid, user.samAccountName)
      .filter((passkey) => passkey.accountSid && passwordSetAt <= passkeyRegisteredAt(passkey));

    // Create a deterministic or random user ID for FIDO
    const webAuthnUserId = crypto.randomBytes(32).toString('hex');

    // Allow callers to bias toward the device's platform authenticator
    // (e.g. Touch ID / Windows Hello) by passing `?promotion=1`.
    const url = new URL(request.url);
    const isPromotion = url.searchParams.get('promotion') === '1';

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userID: new Uint8Array(Buffer.from(webAuthnUserId, 'hex')),
      userName: user.samAccountName,
      userDisplayName: user.displayName,
      attestationType: 'none',
      excludeCredentials: userPasskeys.map(passkey => ({
        id: passkey.id, // Base64URL
        type: 'public-key',
        transports: passkey.transports ? JSON.parse(passkey.transports) : undefined,
      })),
      authenticatorSelection: {
        residentKey: 'required',
        // Legacy companion to residentKey: 'required'. Some authenticators
        // (especially older platform authenticators) still honor this flag.
        requireResidentKey: true,
        userVerification: 'required',
        ...(isPromotion ? { authenticatorAttachment: 'platform' as const } : {}),
      },
    });

    // 3. Save challenge with IP and session binding
    const userAgent = request.headers.get('user-agent') || undefined;
    saveChallenge(
      `reg_${user.samAccountName}`,
      options.challenge,
      webAuthnUserId,
      clientIP,
      'required',
      token,
      userAgent,
    );

    return NextResponse.json(options);
  } catch (error: any) {
    console.error('Registration Options Error:', error);
    return NextResponse.json(
      { error: 'Failed to generate registration options' },
      { status: 500 },
    );
  }
});
