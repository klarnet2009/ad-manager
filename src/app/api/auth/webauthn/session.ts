import { NextRequest, NextResponse } from 'next/server';
import { readSession, extractTokenFromCookieValue } from '@/lib/services/auth.service';
import type { PasskeyRecord } from '@/lib/db/sqlite';
import { SessionConfig } from '@/lib/config';
import type { SessionUser } from '@/lib/types/api';

interface PasskeySession {
  user: SessionUser;
  token: string;
  /** objectSid of the signed-in AD account; null for the local administrator and for sessions from before an update. */
  accountSid: string | null;
  /** When the password of the account was set (ms). Undefined when AD was not asked or did not answer. */
  passwordSetAt?: number;
  /** When the person signed in (ms). */
  signedInAt: number;
}

/**
 * The verified session of the caller, or the 401 response to return. A write
 * always checks the account in AD; a read does so only on request.
 */
export async function requireSession(
  request: NextRequest,
  { checkAccount = request.method !== 'GET' }: { checkAccount?: boolean } = {},
): Promise<PasskeySession | NextResponse> {
  const sessionCookie = request.cookies.get(SessionConfig.cookieName);
  if (!sessionCookie) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const token = extractTokenFromCookieValue(sessionCookie.value);
  const session = await readSession(token, { checkAccount });
  if (!session) {
    return NextResponse.json({ error: 'Invalid session' }, { status: 401 });
  }
  const { objectSid, auth_time, iat } = session.claims;
  return {
    user: session.user,
    token,
    accountSid: typeof objectSid === 'string' ? objectSid : null,
    passwordSetAt: session.passwordSetAt,
    signedInAt: Number(auth_time ?? iat) * 1000,
  };
}

/** A passkey belongs to the AD account that registered it, not to whoever has that name now. */
export function ownsPasskey({ user, accountSid }: PasskeySession, passkey: PasskeyRecord): boolean {
  if (!accountSid) return false;
  return passkey.accountSid ? passkey.accountSid === accountSid : passkey.userId === user.samAccountName;
}

/** For a change that is made only after AD has confirmed the account, such as a passkey, which outlives the session. */
export function directoryUnavailable(): NextResponse {
  return NextResponse.json({ error: 'The directory is unavailable. Try again later.' }, { status: 503 });
}

export function passkeysNeedDirectorySession(passwordSetAt?: number): NextResponse {
  return NextResponse.json(
    {
      error: passwordSetAt === Infinity
        ? 'The directory does not show when your password was set, so a passkey cannot be registered. Change your AD password and sign in again. If this message comes back, ask an administrator.'
        : 'Passkeys need an Active Directory account. Sign in again with your AD password, then register the passkey.',
    },
    { status: 403 },
  );
}
