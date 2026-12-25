import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { installTopLayer } from '../helpers/top-layer';

const session = vi.hoisted(() => ({ role: 'admin', dn: 'CN=Anna,DC=example,DC=com' }));
vi.mock('next/navigation', () => import('../helpers/navigation'));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { dn: session.dn, role: session.role, samAccountName: 'anna', displayName: 'Anna' }, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import PasskeysPage from '@/app/dashboard/security/page';
import { passkeyKind } from '@/app/dashboard/security/passkey-text';
import { csrfFetch } from '@/lib/utils/csrf-client';

const passkey = (id: string, more: object = {}) => ({
  id, deviceType: 'singleDevice', createdAt: '2026-06-01T12:00:00Z', lastUsedAt: null, transports: '["internal"]', aaguid: null,
  providerName: 'Windows Hello', outdated: false, ...more,
});
let passkeys: ReturnType<typeof passkey>[];
let sent: { method: string; url: string; body?: unknown }[];
let answer: (method: string) => Response;

beforeAll(installTopLayer);
beforeEach(() => {
  session.role = 'admin';
  session.dn = 'CN=Anna,DC=example,DC=com';
  passkeys = [passkey('one'), passkey('two', { providerName: null, transports: '["usb"]', outdated: true })];
  sent = [];
  answer = () => Response.json({ success: true });
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('PublicKeyCredential', class {});
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    const method = init?.method ?? 'GET';
    if (method === 'GET') return Response.json({ passkeys });
    sent.push({ method, url: String(input), body: init?.body && JSON.parse(String(init.body)) });
    return answer(method);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <PasskeysPage />
      </ToastProvider>
    </QueryClientProvider>
  );
const choose = async (name: string, action: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
  fireEvent.click(within(screen.getByRole('menu', { name: `Actions for ${name}` })).getByRole('menuitem', { name: action }));
};

describe('Passkeys', () => {
  it('lists kind, last use and what no longer works, and links to the sign-ins of the person', async () => {
    show();
    const [first, second] = within(await screen.findByRole('list', { name: 'Your passkeys' })).getAllByRole('listitem');
    expect(first.textContent).toMatch(/Windows Hello.*On one device.*Added .*2026.*Not used yet/);
    expect(first.textContent).not.toContain('Outdated');
    expect(second.textContent).toMatch(/Security key.*Outdated.*no longer signs you in/);
    expect(screen.getByRole('link', { name: 'Show my sign-ins' }).getAttribute('href')).toBe('/dashboard/audit?view=sign-ins&search=anna');
  });

  it('renames with Enter, never to nothing', async () => {
    show();
    await choose('Windows Hello', 'Rename');
    const dialog = within(screen.getByRole('dialog', { name: 'Rename passkey' }));
    const save = dialog.getByRole<HTMLButtonElement>('button', { name: 'Rename' });
    const field = dialog.getByLabelText('Name');
    expect(save.disabled).toBe(true);
    fireEvent.change(field, { target: { value: '  ' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(field, { target: { value: ' Work laptop ' } });
    fireEvent.submit(field.closest('form')!);
    await waitFor(() => expect(sent).toEqual([{ method: 'PATCH', url: '/api/auth/webauthn/passkeys/one', body: { name: 'Work laptop' } }]));
    expect(await screen.findByText('Passkey renamed to Work laptop')).toBeTruthy();
  });

  it('names the passkey before it deletes it, and keeps the question open on a failure', async () => {
    answer = () => Response.json({ error: 'Passkey not found' }, { status: 404 });
    show();
    await choose('Windows Hello', 'Delete');
    const dialog = within(screen.getByRole('dialog', { name: 'Delete passkey “Windows Hello”?' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Delete passkey' }));
    expect(await dialog.findByText('Passkey not found')).toBeTruthy();
    answer = () => Response.json({ success: true });
    fireEvent.click(dialog.getByRole('button', { name: 'Delete passkey' }));
    expect(await screen.findByText('Passkey deleted')).toBeTruthy();
    expect(sent.map(({ method, url }) => `${method} ${url}`)).toEqual(Array(2).fill('DELETE /api/auth/webauthn/passkeys/one'));
  });

  it('gives the focus to "Register passkey" when the row with the focus is deleted', async () => {
    passkeys = [passkey('one')];
    show();
    await choose('Windows Hello', 'Delete');
    passkeys = [];
    fireEvent.click(within(screen.getByRole('dialog', { name: /^Delete passkey/ })).getByRole('button', { name: 'Delete passkey' }));
    expect(await screen.findByText('No passkeys yet')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Register passkey' })));
  });

  it('explains what a passkey is for, and shows in the page why it was not registered', async () => {
    passkeys = [];
    answer = () => Response.json({ error: 'Sign in again with your AD password' }, { status: 403 });
    show();
    expect(await screen.findByText(/instead of typing your password/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Register passkey' }));
    expect(await screen.findByText('Sign in again with your AD password')).toBeTruthy();
  });

  it('says why a passkey cannot be registered here', async () => {
    vi.stubGlobal('isSecureContext', false);
    show();
    expect(await screen.findByText(/Passkeys need HTTPS/)).toBeTruthy();
    cleanup();
    session.role = 'read_only';
    passkeys = [];
    show();
    expect(await screen.findByText(/Your role signs in with a password/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Register passkey' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Show my sign-ins' })).toBeNull();
  });

  it('offers no registration to the local administrator, who has no AD account', async () => {
    session.dn = 'local:anna';
    passkeys = [];
    show();
    expect(await screen.findByText(/local administrator signs in with a password/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Register passkey' })).toBeNull();
  });
});

it.each([
  ['["internal","hybrid"]', 'multiDevice', 'synced'],
  ['["internal"]', 'singleDevice', 'device'],
  ['["usb","nfc"]', 'singleDevice', 'key'],
  ['["hybrid"]', 'singleDevice', 'phone'],
  [null, 'singleDevice', null],
  ['usb', 'singleDevice', null],
] as const)('reads %s of a %s passkey as %s', (transports, deviceType, kind) => {
  expect(passkeyKind({ transports, deviceType })).toBe(kind);
});
