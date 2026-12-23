import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import SetupPage from '@/app/setup/page';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));

type Answer = { status?: number; body: unknown };
let validate: Answer;
let save: Answer;
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
  const { status = 200, body } = url === '/api/setup' ? save : validate;
  return { ok: status < 400, status, json: async () => body };
});

const type = (id: string, value: string) =>
  fireEvent.change(document.getElementById(id)!, { target: { value } });
const submit = () => fireEvent.submit(document.querySelector('form')!);

function fillConnection() {
  type('setup-domain', 'corp.example.com');
  type('setup-server', 'dc1.corp.example.com');
  type('setup-username', 'svc-adm');
  type('setup-password', 'bind-secret');
}

async function goToReview() {
  fillConnection();
  submit();
  await screen.findByRole('heading', { name: 'Local administrator' });
  type('setup-local-password', 'Str0ng!pass-12');
  type('setup-local-confirm', 'Str0ng!pass-12');
  submit();
  await screen.findByRole('heading', { name: 'Review and save' });
}

describe('Setup wizard', () => {
  beforeEach(() => {
    validate = { body: { success: true, signInGroups: ['Domain Admins'] } };
    save = { body: { success: true, restartRequired: false } };
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('tests the connection, saves without the confirmation field, and ends in a state that cannot save twice', async () => {
    render(<SetupPage />);
    await goToReview();
    expect(screen.getByText('svc-adm@corp.example.com')).toBeTruthy();
    expect(document.body.textContent).not.toContain('bind-secret');
    expect(screen.getByText('Direct members of Domain Admins')).toBeTruthy();

    submit();
    await screen.findByRole('heading', { name: 'AD Manager is ready' });
    const [, init] = fetchMock.mock.calls.find(([url]) => url === '/api/setup')!;
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({ domain: 'corp.example.com', verifyCertificate: true, localAdminUsername: 'admin' });
    expect(body).not.toHaveProperty('localAdminConfirm');
    expect(document.querySelector('form')).toBeNull();

    expect(screen.getByText(/connected to corp\.example\.com/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to sign-in' }).getAttribute('href')).toBe('/login');
  });

  it('gives the command when a restart is needed', async () => {
    save = { body: { success: true, restartRequired: true } };
    render(<SetupPage />);
    await goToReview();
    submit();
    await screen.findByRole('heading', { name: 'Saved. Restart the server to finish' });
    expect(screen.getByText('docker compose restart ad-manager')).toBeTruthy();
  });

  it('goes to the first step when the server refuses the token while saving', async () => {
    save = { status: 401, body: { error: 'Invalid or missing setup token.' } };
    render(<SetupPage />);
    await goToReview();
    submit();
    expect(await screen.findByText('Invalid or missing setup token.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Directory connection' })).toBeTruthy();
  });

  it('does not send a test with missing fields', async () => {
    render(<SetupPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Domain is required')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stays on the first step when the connection fails', async () => {
    validate = { status: 400, body: { error: 'No connection to dc1.' } };
    render(<SetupPage />);
    fillConnection();
    submit();
    expect(await screen.findByText('No connection to dc1.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Directory connection' })).toBeTruthy();
  });

  it('shows a rejected token at its field', async () => {
    validate = { status: 401, body: { error: 'Invalid or missing setup token.' } };
    render(<SetupPage />);
    fillConnection();
    submit();
    expect(await screen.findByText('Invalid or missing setup token.')).toBeTruthy();
    expect(document.getElementById('setup-token')!.getAttribute('aria-invalid')).toBe('true');
  });

  it('does not accept a test of values that were edited while it ran', async () => {
    let answer!: (value: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve as typeof answer; }));
    render(<SetupPage />);
    fillConnection();
    submit();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    type('setup-server', 'dc2.corp.example.com');
    answer({ ok: true, status: 200, json: async () => ({ success: true }) });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' }).getAttribute('aria-busy')).toBeNull());
    expect(screen.queryByText('Connection verified')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Directory connection' })).toBeTruthy();
  });

  it('keeps a save error on the review step', async () => {
    save = { status: 409, body: { error: 'These settings come from the server environment: LDAP_URL.' } };
    render(<SetupPage />);
    await goToReview();
    submit();
    expect(await screen.findByText('The settings were not saved')).toBeTruthy();
    expect(screen.getByText(/LDAP_URL/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeTruthy();
  });
});
