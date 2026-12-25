import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import LoginPage from '@/app/login/page';

const push = vi.fn();
const router = { push };
let params = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => params,
}));

const fetchMock = vi.fn();
const answer = (status: number, json: () => Promise<unknown>, headers = {}) =>
  fetchMock.mockResolvedValue({ ok: status < 400, status, headers: new Headers(headers), json });

function signIn() {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'a.admin' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  fireEvent.submit(document.querySelector('form')!);
}

describe('Sign-in page', () => {
  beforeEach(() => {
    params = new URLSearchParams('redirect=/dashboard/users');
    fetchMock.mockReset();
    push.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens the requested page, and has one heading for a screen reader', async () => {
    answer(200, async () => ({}));
    render(<LoginPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in to AD Manager' })).toBeTruthy();
    signIn();
    await waitFor(() => expect(push).toHaveBeenCalledWith('/dashboard/users'));
  });

  it('asks for missing fields without spending an attempt', () => {
    render(<LoginPage />);
    fireEvent.submit(document.querySelector('form')!);
    expect(screen.getByText('Enter your username')).toBeTruthy();
    expect(screen.getByText('Enter your password')).toBeTruthy();
    expect(document.activeElement?.id).toBe('login-username');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('explains a gateway error instead of showing a parser message', async () => {
    answer(502, async () => { throw new SyntaxError('Unexpected token <'); });
    render(<LoginPage />);
    signIn();
    expect(await screen.findByText(/could not complete the sign-in \(status 502\)/)).toBeTruthy();
  });

  it('tells the owner of an outdated passkey from the autofill list what to do', async () => {
    const signalUnknownCredential = vi.fn(async () => {});
    vi.stubGlobal('PublicKeyCredential', { parseRequestOptionsFromJSON: (o: unknown) => o, signalUnknownCredential });
    vi.stubGlobal('navigator', { credentials: { get: async () => ({ toJSON: () => ({ id: 'key' }) }) } });
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith('/options')
        ? Response.json({ options: {}, sessionId: 's' })
        : Response.json({ error: 'Register the passkey again.', code: 'passkey_outdated' }, { status: 401 }));
    render(<LoginPage />);
    expect(await screen.findByText('Register the passkey again.')).toBeTruthy();
    expect(signalUnknownCredential).toHaveBeenCalledWith(expect.objectContaining({ credentialId: 'key' }));
    expect(push).not.toHaveBeenCalled();
  });

  it('blocks the form while the address is locked out', async () => {
    answer(429, async () => ({ error: 'Too many login attempts.' }), { 'Retry-After': '120' });
    render(<LoginPage />);
    signIn();
    expect(await screen.findByText('Too many login attempts.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Sign in' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('2:00')).toBeTruthy();
  });

  it('says who has access after a refusal, and puts the password ready to be typed again', async () => {
    answer(401, async () => ({ error: 'Invalid username or password' }));
    render(<LoginPage />);
    signIn();
    expect(await screen.findByText('Invalid username or password')).toBeTruthy();
    expect(screen.getByText(/direct member of an allowed group/)).toBeTruthy();
    expect(document.activeElement?.id).toBe('login-password');
  });

  it('sends a name with the domain as it was typed', async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: 'Invalid username or password' }, { status: 401 }));
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'EXAMPLE\\a.admin' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/auth/login'))).toBe(true));
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/api/auth/login'))! as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).username).toBe('EXAMPLE\\a.admin');
  });

  it('says nothing when the person closes the passkey window', async () => {
    vi.stubGlobal('PublicKeyCredential', { parseRequestOptionsFromJSON: (o: unknown) => o, getClientCapabilities: async () => ({ conditionalGet: false }) });
    vi.stubGlobal('navigator', { credentials: { get: async () => { throw new DOMException('x', 'NotAllowedError'); } } });
    fetchMock.mockImplementation(async () => Response.json({ options: {}, sessionId: 's' }));
    render(<LoginPage />);
    const button = screen.getByRole('button', { name: 'Sign in with a passkey' });
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('ends the offer in the username field before the button asks for a passkey, and makes it again after a cancel', async () => {
    // Like Chrome: one request at a time, and an offer that waits until it is aborted.
    let pending = false;
    const asked: (string | undefined)[] = [];
    const get = vi.fn(async ({ signal, mediation }: CredentialRequestOptions) => {
      if (pending) throw new DOMException('A request is already pending.', 'OperationError');
      asked.push(mediation);
      if (mediation !== 'conditional') throw new DOMException('x', 'NotAllowedError');
      pending = true;
      return new Promise((_, reject) => signal!.addEventListener('abort', () => {
        pending = false;
        reject(new DOMException('x', 'AbortError'));
      }));
    });
    vi.stubGlobal('PublicKeyCredential', { parseRequestOptionsFromJSON: (o: unknown) => o });
    vi.stubGlobal('navigator', { credentials: { get } });
    fetchMock.mockImplementation(async () => Response.json({ options: {}, sessionId: 's' }));
    render(<LoginPage />);
    await waitFor(() => expect(asked).toEqual(['conditional']));
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));
    await waitFor(() => expect(asked).toEqual(['conditional', undefined, 'conditional']));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('names the states of an account that refuse a right password', async () => {
    answer(401, async () => ({ error: 'Invalid username or password' }));
    render(<LoginPage />);
    signIn();
    expect(await screen.findByText(/locked, disabled or expired, or need a new password/)).toBeTruthy();
  });

  it('says that a username is too long, and does not send it', () => {
    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'a'.repeat(3000) } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.submit(document.querySelector('form')!);
    expect(screen.getByText('A username has at most 256 characters')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/auth/login'))).toBe(false);
  });

  it('explains why a person is back on this page', () => {
    params = new URLSearchParams('ended=1');
    render(<LoginPage />);
    expect(screen.getByText('Your session ended. Sign in again to go on.')).toBeTruthy();
  });
});
