import { NextRequest, NextResponse } from 'next/server';
import { verifyRegistrationResponse } from '@simplewebauthn/server';
import { getRpId, getExpectedOrigin } from '@/lib/config/webauthn';
import { getChallenge, clearChallenge, savePasskey, validateChallengeIP } from '@/lib/db/sqlite';
import { checkRateLimitResponse } from '@/lib/utils/rate-limiter';
import { getClientIP } from '@/lib/utils/request';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { RolePermissions } from '@/lib/config';
import { hasPermission, forbiddenResponse } from '@/lib/utils/rbac';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { directoryUnavailable, passkeysNeedDirectorySession, requireSession } from '../../session';

// Lightweight AAGUID -> provider registry. Covers the most common
// authenticators we see in the wild; unknown AAGUIDs fall back to "Passkey".
const AAGUID_REGISTRY: Record<string, { name: string; iconLight?: string }> = {
  '00000000-0000-0000-0000-000000000000': { name: 'Unknown' },
  'adce0002-35bc-c60a-648b-0b25f1f05503': { name: 'Chrome on Mac' },
  'b93fd961-f2e6-462f-b122-82002247de78': { name: 'Android Authenticator' },
  'd548826e-79b4-db40-a3d8-11116f7e8349': { name: 'Bitwarden' },
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': { name: 'Google Password Manager' },
  '08987058-cadc-4b81-b6e1-30de50dcbe96': { name: 'Windows Hello' },
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': { name: 'Windows Hello (PIN)' },
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': { name: 'iCloud Keychain' },
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': { name: 'iCloud Keychain' },
  '53414d53-554e-4700-0000-000000000000': { name: 'Samsung Pass' },
};

function resolveProviderName(aaguid: string | undefined): string | null {
  if (!aaguid) return null;
  return AAGUID_REGISTRY[aaguid.toLowerCase()]?.name ?? null;
}

// Post-auth: requires an active session, so CSRF is enforced.
export const POST = withCSRFValidation(async (request: NextRequest) => {
  const clientIP = getClientIP(request);

  // Rate limit: 10 verification attempts per minute per IP
  const rateLimitResponse = checkRateLimitResponse(clientIP, {
    limit: 10,
    windowSec: 60,
    keyPrefix: 'webauthn_reg_verify',
  });
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  try {
    // 1. Verify user is logged in
    const session = await requireSession(request);
    if (session instanceof NextResponse) return session;
    const { user, token, accountSid, passwordSetAt, signedInAt } = session;

    // Same permission check as the options step: a read_only caller must not
    // register by calling verify directly.
    if (!hasPermission(user, 'canManagePasskeys' as keyof typeof RolePermissions.admin)) {
      return forbiddenResponse('You do not have permission to register a passkey');
    }
    if (!accountSid) return passkeysNeedDirectorySession();
    if (passwordSetAt === undefined) return directoryUnavailable();
    // No clock margin here, unlike for the session: a passkey stays valid until the next password change.
    if (!(passwordSetAt <= signedInAt)) return passkeysNeedDirectorySession(passwordSetAt);

    const body = await request.json();

    // 2. Retrieve the challenge
    const key = `reg_${user.samAccountName}`;
    const expectedChallenge = getChallenge(key);

    if (!expectedChallenge) {
      return NextResponse.json({ error: 'Challenge expired or not found' }, { status: 400 });
    }

    // 2a. Validate session token binding
    if (expectedChallenge.sessionToken && expectedChallenge.sessionToken !== token) {
      clearChallenge(key);
      console.warn('[WEBAUTHN] Challenge session token mismatch');
      return NextResponse.json({ error: 'Challenge session mismatch' }, { status: 400 });
    }

    // 2b. Validate IP address matches
    if (!validateChallengeIP(key, clientIP)) {
      clearChallenge(key);
      console.warn('[WEBAUTHN] Challenge IP mismatch');
      return NextResponse.json({ error: 'Challenge IP mismatch' }, { status: 400 });
    }

    // 3. Verify the response
    const rpID = getRpId(request, request.url);
    const expectedOrigin = getExpectedOrigin(request, request.url);

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body,
        expectedChallenge: expectedChallenge.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
    } catch (error: any) {
      // Clear challenge on verification failure
      clearChallenge(key);
      console.error('Registration verification failed:', error);
      // Do not echo the raw WebAuthn error message — it can
      // expose challenge / origin internals.
      return NextResponse.json({ error: 'Verification failed' }, { status: 400 });
    }

    const { verified, registrationInfo } = verification;

    if (verified && registrationInfo) {
      const { credential, credentialDeviceType, credentialBackedUp, aaguid } = registrationInfo;

      // Ensure the generated webAuthnUserId matches the one from the options phase
      if (!expectedChallenge.userId) {
        clearChallenge(key);
        throw new Error('Missing FIDO user ID in challenge store');
      }

      // Persist AAGUID + resolved provider name for richer UI labelling.
      const providerName = resolveProviderName(aaguid);

      // 4. Save the passkey
      savePasskey({
        id: credential.id, // Base64URL string
        userId: user.samAccountName,
        webAuthnUserId: expectedChallenge.userId,
        credentialPublicKey: credential.publicKey,
        counter: credential.counter,
        transports: credential.transports ? JSON.stringify(credential.transports) : null,
        credentialDeviceType,
        credentialBackedUp: credentialBackedUp ? 1 : 0,
        aaguid: aaguid ?? null,
        providerName,
        accountSid,
      });

      clearChallenge(key);

      // Log every passkey registration, so that an unexpected factor enrollment
      // can be reviewed in the audit trail.
      // TODO: add 'passkey_registered' to AuditAction.
      try {
        await logAuditEvent('user_modified', 'user', user.displayName, auditActor(user), {
          details: `Passkey registered (${providerName || 'unknown provider'}, AAGUID ${aaguid || 'n/a'})`,
          severity: 'warning',
        });
      } catch (auditErr) {
        console.error('[Passkey REGISTER] Audit log failed:', auditErr);
      }

      return NextResponse.json({ verified: true });
    }

    // Clear challenge on failure
    clearChallenge(key);
    return NextResponse.json({ error: 'Verification failed' }, { status: 400 });
  } catch (error: any) {
    // Ensure challenge is cleared on any error
    console.error('Registration Verify Error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Passkey verify') },
      { status: 500 },
    );
  }
});
