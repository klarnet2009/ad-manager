'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fetchSession, onSessionCleared, SESSION_TTL_MS, SessionContext, type SessionState } from './use-session';

export interface InitialSession extends SessionState {
  /** Epoch milliseconds. */
  readAt: number;
}

/**
 * Gives `useSession` and `usePermissions` the session that the server has read
 * for this page, so controls that depend on the role are right at the first paint.
 */
export function SessionProvider({ initial, children }: { initial: InitialSession; children: ReactNode }) {
  const [session, setSession] = useState<SessionState>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const read = useCallback((keepWhenSignedOut: boolean) => {
    setLoading(true);
    fetchSession()
      .then((next) => {
        if (next.user || !keepWhenSignedOut) setSession(next);
        setError(null);
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure : new Error(String(failure))))
      .finally(() => setLoading(false));
  }, []);
  const refetch = useCallback(() => read(false), [read]);

  // Whoever ends the session also opens the sign-in page, with the way back. Showing "nobody" here would start a second navigation without it.
  useEffect(() => onSessionCleared(() => read(true)), [read]);

  // Back can bring up a page from the router cache that was made for another sign-in.
  useEffect(() => {
    if (Date.now() - initial.readAt <= SESSION_TTL_MS) return;
    const timer = setTimeout(refetch);
    return () => clearTimeout(timer);
  }, [initial.readAt, refetch]);

  const value = useMemo(
    // Reading a known session again is not "loading": nothing on the page may disappear for it.
    () => ({ ...session, loading: loading && !session.user, error, refetch }),
    [session, loading, error, refetch]
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
