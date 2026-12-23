import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, objectUrl } from '@/lib/query/api';

const answer = (make: () => Response | Promise<Response>) => {
  const fetchMock = vi.fn<typeof fetch>(async (url) =>
    String(url) === '/api/auth/csrf' ? Response.json({ token: 't' }) : make()
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const failure = (promise: Promise<unknown>) => promise.then(() => expect.fail('resolved'), (error: ApiError) => error);

afterEach(() => vi.unstubAllGlobals());

describe('api', () => {
  it('leaves empty parameters out and returns the JSON answer', async () => {
    const fetchMock = answer(() => Response.json({ ok: 1 }));
    await expect(api('/api/users', { params: { search: '', ou: undefined, action: [], enabled: false, severity: ['error', 'critical'] } })).resolves.toEqual({ ok: 1 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/users?enabled=false&severity=error%2Ccritical');
  });

  it('sends a change as JSON with the CSRF token', async () => {
    const fetchMock = answer(() => Response.json({}));
    await api(objectUrl('users', 'CN=A B,DC=x', 'enable'), { method: 'POST', json: { confirm: true } });
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe('/api/users/CN%3DA%20B%2CDC%3Dx/enable');
    expect(new Headers(init!.headers).get('x-csrf-token')).toBe('t');
    expect(init!.body).toBe('{"confirm":true}');
  });

  it('keeps the code, the request ID and the rest of an error answer', async () => {
    answer(() => Response.json({ error: 'Down', code: 'directory_unavailable', requestId: 'r1', domain: 'example.com' }, { status: 503 }));
    const error = await failure(api('/api/dashboard/stats'));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ message: 'Down', status: 503, code: 'directory_unavailable', requestId: 'r1', outcomeUnknown: false });
    expect(error.data.domain).toBe('example.com');
  });

  it('finds a code, the request ID and a sentence when a proxy answers instead of the application', async () => {
    answer(() => new Response('<html>502</html>', { status: 502, headers: { 'X-Request-ID': 'r2' } }));
    const error = await failure(api('/api/users'));
    expect(error).toMatchObject({ status: 502, code: 'server_error', requestId: 'r2' });
    expect(error.message).toBe('The server is not available. Try again in a moment.');
  });

  it('says what to do when the session is over, in place of "Authentication required"', async () => {
    window.history.replaceState(null, '', '/login');
    answer(() => Response.json({ error: 'Authentication required' }, { status: 401 }));
    expect((await failure(api('/api/users'))).message).toBe('Your session ended. Sign in in a new tab, then try again.');
  });

  it('asks for the typed name also when the answer has no code', async () => {
    answer(() => Response.json({ error: 'This is a privileged object. Type its name (krbtgt) to confirm.' }, { status: 400 }));
    expect(await failure(api('/api/x'))).toMatchObject({ code: 'name_required' });
  });

  it('says how long to wait after too many requests', async () => {
    answer(() => Response.json({ error: 'Slow down' }, { status: 429, headers: { 'Retry-After': '12' } }));
    expect(await failure(api('/api/x'))).toMatchObject({ code: 'rate_limited', retryAfter: 12 });
  });

  it('does not claim that a change failed when the connection broke', async () => {
    const broken = () => Promise.reject(new TypeError('Failed to fetch'));
    answer(broken);
    const write = await failure(api('/api/users/a', { method: 'PUT', json: {} }));
    expect(write).toMatchObject({ code: 'network', outcomeUnknown: true });
    expect(write.message).toContain('may have been made');
    expect(await failure(api('/api/users'))).toMatchObject({ code: 'offline', outcomeUnknown: false });
  });

  it('stops a read after its time limit, and passes on an abort by the caller', async () => {
    const hang = (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
    vi.stubGlobal('fetch', vi.fn(hang));
    expect(await failure(api('/api/users', { timeoutMs: 5 }))).toMatchObject({ code: 'timeout' });

    const controller = new AbortController();
    const pending = failure(api('/api/users', { signal: controller.signal }));
    controller.abort();
    expect((await pending).name).toBe('AbortError');
  });
});
