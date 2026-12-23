/** For server components only: it reaches the database. Do not export it from an index file. */

import { cookies } from 'next/headers';
import { SessionConfig } from '@/lib/config/app.config';
import { extractTokenFromCookieValue, readSession } from '@/lib/services/auth.service';
import type { InitialSession } from './session-provider';

export async function readInitialSession(): Promise<InitialSession> {
  const cookie = (await cookies()).get(SessionConfig.cookieName);
  const session = cookie ? await readSession(extractTokenFromCookieValue(cookie.value)) : null;
  const readAt = Date.now();
  if (!session) return { user: null, expiresAt: null, readAt };
  const { dn, samAccountName, displayName, email, role } = session.user;
  return {
    user: { dn, samAccountName, displayName, email, role },
    expiresAt: session.claims.exp ? session.claims.exp * 1000 : null,
    readAt,
  };
}
