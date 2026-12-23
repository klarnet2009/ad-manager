import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/hooks/use-session', () => ({ clearSessionCache: vi.fn() }));

import { SESSION_ENDED_EVENT } from '@/components/layout/leave';
import { clearSessionCache } from '@/lib/hooks/use-session';
import { csrfFetch } from '@/lib/utils/csrf-client';

let status = 401;
beforeEach(() => {
  window.history.replaceState(null, '', '/dashboard/users');
  vi.stubGlobal('fetch', async (url: string) => (url === '/api/auth/csrf' ? Response.json({ token: 't' }) : new Response('{}', { status })));
});
afterEach(() => vi.unstubAllGlobals());

describe('a request after the session has ended', () => {
  it('leaves the page to an editor with unsaved changes, asks it every time, and reads the session after the next good answer', async () => {
    const asked = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener(SESSION_ENDED_EVENT, asked);
    // jsdom reports a navigation as "not implemented" on the console.
    const navigations = vi.spyOn(console, 'error').mockImplementation(() => {});

    await csrfFetch('/api/users/a', { method: 'PUT' });
    await csrfFetch('/api/users/a', { method: 'PUT' });
    expect(asked).toHaveBeenCalledTimes(2);
    expect(navigations).not.toHaveBeenCalled();
    expect(clearSessionCache).not.toHaveBeenCalled();

    status = 200;
    await csrfFetch('/api/users/a', { method: 'PUT' });
    await csrfFetch('/api/users/a', { method: 'PUT' });
    expect(clearSessionCache).toHaveBeenCalledTimes(1);

    status = 401;
    window.removeEventListener(SESSION_ENDED_EVENT, asked);
    await csrfFetch('/api/users');
    expect(clearSessionCache).toHaveBeenCalledTimes(2);
  });
});
