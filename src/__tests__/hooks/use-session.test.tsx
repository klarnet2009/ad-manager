import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { clearSessionCache, useSession } from '@/lib/hooks/use-session';

const user = { samAccountName: 'a.admin', displayName: 'Anna Admin', email: '', role: 'admin' };

beforeEach(() => clearSessionCache());
afterEach(() => vi.unstubAllGlobals());

describe('useSession', () => {
  it('never settles without a user while an aborted request is replaced by a new one', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      setTimeout(() => resolve(Response.json({ user })), 20);
    })));
    const seen: Array<{ loading: boolean; name?: string }> = [];
    renderHook(() => {
      const session = useSession();
      seen.push({ loading: session.loading, name: session.user?.samAccountName });
    }, { wrapper: StrictMode });
    await waitFor(() => expect(seen.at(-1)).toEqual({ loading: false, name: 'a.admin' }));
    expect(seen).not.toContainEqual({ loading: false, name: undefined });
  });

  it('reports a server error as an error, not as a sign-out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    const { result } = renderHook(() => useSession());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeInstanceOf(Error);
  });
});
