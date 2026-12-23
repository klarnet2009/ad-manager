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
}

/** The verified session of the caller, or the 401 response to return. */
export async function requireSession(request: NextRequest): Promise<PasskeySession | NextResponse> {
  const sessionCookie = request.cookies.get(SessionConfig.cookieName);
  if (!sessionCookie) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const token = extractTokenFromCookieValue(sessionCookie.value);
  const session = await readSession(token);
  if (!session) {
    return NextResponse.json({ error: 'Invalid session' }, { status: 401 });
  }
  const { objectSid } = session.claims;
  return { user: session.user, token, accountSid: typeof objectSid === 'string' ? objectSid : null };
}

/** A passkey belongs to the AD account that registered it, not to whoever has that name now. */
export function ownsPasskey({ user, accountSid }: PasskeySession, passkey: PasskeyRecord): boolean {
  if (!accountSid) return false;
  return passkey.accountSid ? passkey.accountSid === accountSid : passkey.userId === user.samAccountName;
}

export function passkeysNeedDirectorySession(): NextResponse {
  return NextResponse.json(
    { error: 'Passkeys need an Active Directory account. Sign in again with your AD password, then register the passkey.' },
    { status: 403 },
  );
}
