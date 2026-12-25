import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import NewUserDialog from '@/components/users/NewUserDialog';
import ResetPasswordDialog from '@/components/users/ResetPasswordDialog';
import { toUserRow } from '@/lib/types/dto';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { installTopLayer } from '../helpers/top-layer';

vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

const SALES = 'OU=Sales,DC=example,DC=com';
const CONTROLLERS = 'OU=Domain Controllers,DC=example,DC=com';
const user = (more: object = {}) =>
  toUserRow({ dn: 'CN=Jane Roe,OU=Staff,DC=example,DC=com', samAccountName: 'jane', displayName: 'Jane Roe', userAccountControl: 512, lockedAt: null, ...more });
let answer: (body: any) => Response;
let rules: object;
let domainMinimum: number;
let sent: any[];
const writeText = vi.fn<(text: string) => Promise<void>>();

beforeAll(installTopLayer);
beforeEach(() => {
  sent = [];
  rules = { minLength: 12 };
  domainMinimum = 7;
  localStorage.clear();
  writeText.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    if (init?.method && init.method !== 'GET') {
      sent.push(JSON.parse(String(init.body)));
      return answer(sent.at(-1));
    }
    if (String(input).includes('/api/ous')) return Response.json({ items: [{ dn: SALES, name: 'Sales' }, { dn: CONTROLLERS, name: 'Domain Controllers' }], baseDN: 'DC=example,DC=com' });
    if (String(input).includes('suffixes')) return Response.json(['example.com']);
    if (String(input).includes('local-password-policy')) return Response.json(rules);
    return Response.json({ maxAgeDays: 42, minAgeDays: 1, minLength: domainMinimum, historyLength: 24 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const wrap = (children: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>);

describe('reset password', () => {
  it('sends the password that is on screen, copies it and says what the server did', async () => {
    answer = () => Response.json({ success: true, unlocked: true, forceChangeOnNextLogin: true, warnings: [] });
    const onClose = vi.fn();
    wrap(<ResetPasswordDialog isOpen onClose={onClose} user={user({ lockedAt: '2026-07-01T08:00:00Z' })} />);
    const password = (screen.getByLabelText('New password') as HTMLInputElement).value;
    expect(password).toHaveLength(16);
    fireEvent.click(screen.getByRole('button', { name: 'Reset and copy' }));

    expect(await screen.findByText('The account is unlocked')).toBeTruthy();
    expect(sent).toEqual([{ newPassword: password, forceChangeOnNextLogin: true, unlock: true, confirm: true }]);
    expect(writeText).toHaveBeenCalledWith(password);
    expect(screen.getByText(password)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('does not announce a change at the next logon that the server left out', async () => {
    answer = () => Response.json({ success: true, forceChangeOnNextLogin: false, warnings: ['The account is disabled'] });
    wrap(<ResetPasswordDialog isOpen onClose={vi.fn()} user={user()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset and copy' }));
    expect(await screen.findByText('The account is disabled')).toBeTruthy();
    expect(screen.queryByText(/must be changed at the next logon/)).toBeNull();
  });

  it('asks before it closes with a password that nobody has', async () => {
    writeText.mockRejectedValue(new Error('blocked'));
    answer = () => Response.json({ success: true });
    const onClose = vi.fn();
    wrap(<ResetPasswordDialog isOpen onClose={onClose} user={user()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset and copy' }));
    expect(await screen.findByText(/press Ctrl\+C/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('Close without copying the password?')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps a password of its own in the field when the reset fails, and does not send a weak one', async () => {
    answer = () => Response.json({ error: 'The password was used before' }, { status: 400 });
    wrap(<ResetPasswordDialog isOpen onClose={vi.fn()} user={user()} />);
    const field = screen.getByLabelText('New password');
    fireEvent.change(field, { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset and copy' }));
    expect(await screen.findByText(/does not meet the rules/)).toBeTruthy();
    expect(sent).toEqual([]);
    fireEvent.change(field, { target: { value: 'Long-enough-2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset and copy' }));
    expect(await screen.findByText('The password was used before')).toBeTruthy();
    expect(field).toHaveProperty('value', 'Long-enough-2026');
  });
});

describe('rules of the password', () => {
  const items = () => screen.getAllByRole('listitem').map((item) => item.textContent);
  const reset = () => wrap(<ResetPasswordDialog isOpen onClose={vi.fn()} user={user()} />);
  const type = (value: string) => fireEvent.change(screen.getByLabelText('New password'), { target: { value } });

  it('neither shows nor asks for a rule that is switched off', async () => {
    rules = { minLength: 10, maxLength: 256, requireUppercase: true, requireLowercase: true, requireNumbers: true, requireSpecialChars: false };
    answer = () => Response.json({ success: true });
    reset();
    type('Abcdef12345');
    await waitFor(() => expect(items()).toEqual(['10 characters, met', 'Uppercase letter, met', 'Lowercase letter, met', 'Number, met']));
    fireEvent.click(screen.getByRole('button', { name: 'Reset and copy' }));
    await waitFor(() => expect(sent).toHaveLength(1));
  });

  it('generates no more characters than the maximum, and names the maximum when it is exceeded', async () => {
    rules = { minLength: 8, maxLength: 12, requireUppercase: true, requireLowercase: true, requireNumbers: true, requireSpecialChars: true };
    reset();
    const value = () => (screen.getByLabelText('New password') as HTMLInputElement).value;
    await waitFor(() => expect(value()).toHaveLength(12));
    fireEvent.click(screen.getByRole('button', { name: 'Generate another password' }));
    expect(value()).toHaveLength(12);
    type('Abcdef-1234567');
    expect(items()).toContain('At most 12 characters, missing');
  });

  it('asks for the minimum of the domain when that is larger', async () => {
    domainMinimum = 14;
    reset();
    type('Abcdef-12345');
    await waitFor(() => expect(items()[0]).toBe('14 characters, missing'));
  });

  it('shows the contradiction when the domain asks for more than the maximum allows', async () => {
    rules = { minLength: 8, maxLength: 12 };
    domainMinimum = 14;
    reset();
    await waitFor(() => expect(items()[0]).toBe('14 characters, missing'));
  });
});

describe('new user', () => {
  const open = (props: object = {}) => wrap(<NewUserDialog isOpen onClose={vi.fn()} canSetGroups onOpenUser={vi.fn()} ou={SALES} {...props} />);
  const write = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('fills the other names until one is edited, and creates the account where the footer says', async () => {
    answer = (body) => Response.json({ ...body, dn: `CN=${body.displayName},${SALES}`, warnings: [] }, { status: 201 });
    open();
    expect((await screen.findByText(/Will be created in/)).textContent).toContain('Sales');
    await screen.findByText('@example.com');
    write('First name', 'Jānis');
    write('Last name', 'Bērziņš');
    expect(screen.getByLabelText('Display name')).toHaveProperty('value', 'Jānis Bērziņš');
    write('Username', 'janis');
    write('Last name', 'Kalniņš');
    expect(screen.getByLabelText('Display name')).toHaveProperty('value', 'Jānis Kalniņš');
    expect(screen.getByLabelText('Username')).toHaveProperty('value', 'janis');

    fireEvent.click(screen.getByRole('button', { name: 'Create and copy password' }));
    expect(await screen.findByRole('heading', { name: 'Jānis Kalniņš created' })).toBeTruthy();
    expect(sent[0]).toMatchObject({ samAccountName: 'janis', userPrincipalName: 'janis@example.com', ou: SALES, mustChangePassword: true, memberOf: [] });
    expect(writeText).toHaveBeenCalledWith(sent[0].password);
    expect(screen.getByText(sent[0].password)).toBeTruthy();
  });

  it('shows what is missing, and a taken name with everything still filled in', async () => {
    answer = () => Response.json({ error: 'The logon name j.roe is already in use. Choose another one', code: 'name_taken' }, { status: 409 });
    open({ ou: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Create and copy password' }));
    expect(await screen.findByText('Enter a name')).toBeTruthy();
    expect(screen.getByText('Choose where to create the account')).toBeTruthy();
    expect(sent).toEqual([]);
    cleanup();

    open();
    await screen.findByText('@example.com');
    write('First name', 'Jane');
    write('Last name', 'Roe');
    fireEvent.click(screen.getByRole('button', { name: 'Create and copy password' }));
    const text = 'The logon name j.roe is already in use. Choose another one.';
    expect(await screen.findByText(text)).toBeTruthy();
    const username = screen.getByLabelText('Username');
    expect(username).toHaveProperty('value', 'j.roe');
    expect(username.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(username));
    write('Username', 'j.roe2');
    expect(screen.queryByText(text)).toBeNull();

    // The other name that can be taken is the one of the object in its OU.
    answer = () => Response.json({ error: 'Sales already contains an object called "Jane Roe". Change the display name or choose another place', code: 'name_taken' }, { status: 409 });
    fireEvent.click(screen.getByRole('button', { name: 'Create and copy password' }));
    await waitFor(() => expect(screen.getByLabelText('Display name').getAttribute('aria-invalid')).toBe('true'));
  });

  it('refuses a username with a dot at the end, and a name that is too long', async () => {
    open();
    await screen.findByText('@example.com');
    write('First name', 'J'.repeat(65));
    write('Display name', 'Jane Roe');
    write('Username', 'ends.');
    fireEvent.click(screen.getByRole('button', { name: 'Create and copy password' }));
    expect(await screen.findByText('A username cannot end with a dot')).toBeTruthy();
    expect(screen.getByText('At most 64 characters')).toBeTruthy();
    expect(screen.getByLabelText('First name').getAttribute('aria-invalid')).toBe('true');
    expect(sent).toEqual([]);
  });

  it('shows a user principal name that is in use at its field, until it is changed', async () => {
    const text = 'This user principal name is already in use';
    answer = () => Response.json({ error: text, code: 'name_taken', field: 'userPrincipalName' }, { status: 409 });
    open();
    await screen.findByText('@example.com');
    write('First name', 'Jane');
    write('Last name', 'Roe');
    fireEvent.click(screen.getByRole('button', { name: 'Create and copy password' }));
    expect(await screen.findByText(text)).toBeTruthy();
    const field = screen.getByRole('textbox', { name: 'User principal name' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Display name').getAttribute('aria-invalid')).toBeNull();
    fireEvent.change(field, { target: { value: 'jane.roe' } });
    expect(screen.queryByText(text)).toBeNull();
  });

  it('warns before an account goes to the domain controllers', async () => {
    open();
    await screen.findByText('@example.com');
    expect(screen.queryByText(/holds the domain controllers/)).toBeNull();
    cleanup();
    open({ ou: CONTROLLERS });
    expect(await screen.findByText(/holds the domain controllers/)).toBeTruthy();
  });

  it('does not offer groups to somebody who may not set them', async () => {
    open({ canSetGroups: false });
    await waitFor(() => expect(screen.getByText(/Only administrators can add/)).toBeTruthy());
    expect(screen.queryByLabelText('Groups')).toBeNull();
  });
});
