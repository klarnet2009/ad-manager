import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import LoginPage from '@/app/login/page';

const push = vi.fn();
const router = { push };
const params = new URLSearchParams('redirect=/dashboard/users');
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
    fetchMock.mockReset();
    push.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('names the server from the address and opens the requested page', async () => {
    answer(200, async () => ({}));
    render(<LoginPage />);
    expect(screen.getByText(window.location.host)).toBeTruthy();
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
  });
});
