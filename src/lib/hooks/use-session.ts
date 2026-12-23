'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Session user shape returned by `GET /api/auth/session`.
 *
 * Mirrors `SessionUser` from `@/lib/types/api` but is declared client-side so
 * the hook stays free of server-only imports. Update both in lockstep if the
 * server payload changes.
 */
export interface SessionUser {
  dn?: string;
  samAccountName: string;
  displayName: string;
  email: string;
  role: string;
  permissions?: unknown[];
}

export interface UseSessionResult {
  user: SessionUser | null;
  loading: boolean;
  error: Error | null;
  /** Session expiry as epoch milliseconds, when the server reports one. */
  expiresAt: number | null;
  refetch: () => void;
}

// Module-level cache: lets sibling components share a single in-flight result
// without pulling in a state library. TTL is conservative (30s) — the HttpOnly
// cookie is the real source of truth, this is just a UI convenience.
interface SessionState {
  user: SessionUser | null;
  expiresAt: number | null;
}

let cached: (SessionState & { ts: number }) | null = null;
const TTL_MS = 30_000;

async function fetchSession(signal?: AbortSignal): Promise<SessionState> {
  const res = await fetch('/api/auth/session', {
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status === 401) {
    return { user: null, expiresAt: null };
  }
  if (!res.ok) {
    throw new Error(`session ${res.status}`);
  }
  const data = await res.json();
  return {
    user: (data?.user ?? null) as SessionUser | null,
    expiresAt: data?.expiresAt ? new Date(data.expiresAt).getTime() : null,
  };
}

export function useSession(): UseSessionResult {
  const [initialCache] = useState(() => cached);
  const [user, setUser] = useState<SessionUser | null>(initialCache?.user ?? null);
  const [loading, setLoading] = useState<boolean>(!initialCache);
  const [error, setError] = useState<Error | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(initialCache?.expiresAt ?? null);

  const load = useCallback((signal?: AbortSignal) => {
    fetchSession(signal)
      .then((session) => {
        cached = { ...session, ts: Date.now() };
        setUser(session.user);
        setExpiresAt(session.expiresAt);
        setError(null);
      })
      .catch((e: unknown) => {
        if (e instanceof Error && e.name === 'AbortError') return;
        setError(e instanceof Error ? e : new Error(String(e)));
      })
      // An aborted request says nothing about the session, so the state must not settle on it.
      .finally(() => { if (!signal?.aborted) setLoading(false); });
  }, []);

  const refetch = useCallback(() => {
    setLoading(true);
    load();
  }, [load]);

  useEffect(() => {
    if (initialCache && Date.now() - initialCache.ts < TTL_MS) return;
    const ac = new AbortController();
    load(ac.signal);
    return () => ac.abort();
  }, [initialCache, load]);

  return { user, loading, error, expiresAt, refetch };
}

/**
 * Clear the cached session user. Call this on logout so a subsequent
 * `useSession()` mount refetches instead of serving the stale value.
 */
export function clearSessionCache(): void {
  cached = null;
}
