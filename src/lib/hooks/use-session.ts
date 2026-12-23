'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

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

export interface SessionState {
  user: SessionUser | null;
  expiresAt: number | null;
}

/** Filled by `SessionProvider` with the session that the server read for the page. */
export const SessionContext = createContext<UseSessionResult | null>(null);

// Module-level cache for pages without a provider: sibling components share one
// result. TTL is conservative (30s) — the HttpOnly cookie is the real source of
// truth, this is just a UI convenience.
let cached: (SessionState & { ts: number }) | null = null;
export const SESSION_TTL_MS = 30_000;

const listeners = new Set<() => void>();

/** Calls `listener` whenever the known session is dropped. Returns the way to stop. */
export function onSessionCleared(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export async function fetchSession(signal?: AbortSignal): Promise<SessionState> {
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

/** The signed-in person. Known at the first paint below a `SessionProvider`, loaded otherwise. */
export function useSession(): UseSessionResult {
  const provided = useContext(SessionContext);
  const loaded = useLoadedSession(provided === null);
  return provided ?? loaded;
}

function useLoadedSession(enabled: boolean): UseSessionResult {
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
    if (!enabled) return;
    if (initialCache && Date.now() - initialCache.ts < SESSION_TTL_MS) return;
    const ac = new AbortController();
    load(ac.signal);
    return () => ac.abort();
  }, [enabled, initialCache, load]);

  return { user, loading, error, expiresAt, refetch };
}

/** Drop the known session, for example after signing out or extending it. It is read again where it is on screen. */
export function clearSessionCache(): void {
  cached = null;
  listeners.forEach((listener) => listener());
}
