import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { ReactNode } from 'react';
import { SessionProvider } from '@/lib/hooks/session-provider';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { clearSessionCache, useSession } from '@/lib/hooks/use-session';

const user = { samAccountName: 'o.op', displayName: 'Olga Op', email: '', role: 'operator' };
const at = (readAt: number) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <SessionProvider initial={{ user, expiresAt: 1, readAt }}>{children}</SessionProvider>;
  };

afterEach(() => vi.unstubAllGlobals());

describe('SessionProvider', () => {
  it('knows the role in the HTML of the server', () => {
    function Buttons() {
      const { can } = usePermissions();
      return <p>{can('canCreateUsers') ? 'New user' : ''}{can('canDeleteUsers') ? 'Delete' : ''}</p>;
    }
    const Wrapper = at(Date.now());
    expect(renderToString(<Wrapper><Buttons /></Wrapper>)).toBe('<p>New user</p>');
  });

  it('does not ask again for a page that has just been read', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(useSession, { wrapper: at(Date.now()) });
    expect(result.current).toMatchObject({ user, loading: false, expiresAt: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the session again when it is dropped, and shows the known one meanwhile', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ user: { ...user, role: 'admin' }, expiresAt: '2026-12-23T10:00:00Z' })));
    const { result } = renderHook(() => ({ session: useSession(), ...usePermissions() }), { wrapper: at(Date.now()) });
    expect(result.current.isAdmin).toBe(false);
    act(() => clearSessionCache());
    expect(result.current.session).toMatchObject({ user, loading: false });
    await waitFor(() => expect(result.current.isAdmin).toBe(true));
    expect(result.current.session.expiresAt).toBe(Date.parse('2026-12-23T10:00:00Z'));
  });

  it('leaves the navigation to the one who ended the session', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(useSession, { wrapper: at(Date.now()) });
    await act(async () => clearSessionCache());
    expect(fetchMock).toHaveBeenCalled();
    expect(result.current).toMatchObject({ user, loading: false });
  });

  it('checks a page from the router cache, which can belong to a former sign-in', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
    const { result } = renderHook(useSession, { wrapper: at(Date.now() - 60_000) });
    await waitFor(() => expect(result.current.user).toBeNull());
  });
});
