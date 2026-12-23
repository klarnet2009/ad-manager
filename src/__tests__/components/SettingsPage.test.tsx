import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';
import { installTopLayer } from '../helpers/top-layer';

const session = vi.hoisted(() => ({ role: 'admin' }));
vi.mock('next/navigation', () => import('../helpers/navigation'));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: session.role, samAccountName: 'me', displayName: 'Me' }, loading: false, error: null, refetch: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import SettingsPage from '@/app/dashboard/settings/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const RULES = { minLength: 12, maxLength: 256, requireUppercase: true, requireLowercase: true, requireNumbers: true, requireSpecialChars: true };
const CONFIG = {
  appName: 'AD Manager', version: '2.1.0', buildDate: null,
  ldapUrl: 'ldaps://dc1.example.com', ldapBaseDN: 'DC=example,DC=com', ldapBindDN: 'svc@example.com', setupTokenConfigured: false,
  roleGroups: { signIn: ['CN=Domain Admins,CN=Users,DC=example,DC=com'], admin: ['Domain Admins'], operator: ['CN=Help Desk,OU=Groups,DC=example,DC=com'] },
};
let answers: Record<string, () => Response>;
let saved: unknown[];

beforeAll(installTopLayer);
beforeEach(() => {
  session.role = 'admin';
  saved = [];
  answers = {
    '/api/setup/validate': () => Response.json(CONFIG),
    '/api/dashboard/stats': () => Response.json({ domain: 'example.com', directoryReachable: true, recentActivity: [], securityAlerts: [] }),
    '/api/domains/password-policy': () => Response.json({ maxAgeDays: 42, minAgeDays: 1, minLength: 8, historyLength: 24 }),
    '/api/domains/local-password-policy': () => Response.json(RULES),
  };
  vi.mocked(csrfFetch).mockImplementation(async (input, init) => {
    if (init?.method === 'POST') {
      saved.push(JSON.parse(String(init.body)));
      return Response.json({ success: true });
    }
    return answers[new URL(String(input), 'http://localhost').pathname]();
  });
});
afterEach(cleanup);

const show = (section = '') => {
  window.history.replaceState({}, '', `/dashboard/settings${section && `?section=${section}`}`);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <SettingsPage />
      </ToastProvider>
    </QueryClientProvider>
  );
};
const heading = (name: string) => screen.findByRole('heading', { level: 2, name });

describe('sections', () => {
  it('keeps the open section in the address', async () => {
    show('roles');
    await heading('Roles');
    fireEvent.click(screen.getByRole('link', { name: 'About' }));
    await heading('About');
    expect(window.location.search).toBe('?section=about');
    expect(screen.getByRole('link', { name: 'About' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByText('AD Manager 2.1.0')).toBeTruthy();
  });

  it('says in the page why the setup cannot run again', async () => {
    show('connection');
    expect(await screen.findByText(/To run the setup again, first set SETUP_TOKEN/)).toBeTruthy();
  });

  it('gives other roles no connection and no diagnostics, not even by address', async () => {
    session.role = 'operator';
    show('diagnostics');
    await heading('Password policy');
    expect(within(screen.getByRole('navigation', { name: 'Settings sections' })).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Password policy', 'Roles', 'Appearance', 'About',
    ]);
    // They read the rules, and cannot change them.
    expect(await screen.findByText('12 to 256 characters')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('password rules', () => {
  it('offers no form when the rules cannot be loaded, because saving would overwrite them', async () => {
    answers['/api/domains/local-password-policy'] = () => Response.json({}, { status: 500 });
    show('password-policy');
    expect(await screen.findByText('The rules could not be loaded')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('saves the whole set, and only after a change', async () => {
    show('password-policy');
    const min = await screen.findByLabelText('Minimum length');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.change(min, { target: { value: '14' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Special characters' }));
    expect(screen.getByText('2 unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Password rules saved')).toBeTruthy();
    expect(saved).toEqual([{ ...RULES, minLength: 14, requireSpecialChars: false }]);
  });

  it('does not send a length that makes no sense', async () => {
    show('password-policy');
    const min = await screen.findByLabelText('Minimum length');
    for (const value of ['', '0', '300', '12.5']) {
      fireEvent.change(min, { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByText('Enter a number from 1 to 256')).toBeTruthy();
    }
    fireEvent.change(min, { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Maximum length'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Cannot be less than the minimum')).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it('asks before another section takes unsaved changes away', async () => {
    show('password-policy');
    fireEvent.change(await screen.findByLabelText('Minimum length'), { target: { value: '14' } });
    fireEvent.click(screen.getByRole('link', { name: 'Roles' }));
    expect(screen.getByText('Discard your changes?')).toBeTruthy();
    expect(window.location.search).toBe('?section=password-policy');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await heading('Roles');
  });
});

it('shows the groups behind the roles, and warns when operators cannot sign in', async () => {
  show('roles');
  expect(await screen.findByText('Help Desk')).toBeTruthy();
  expect(screen.getByText('CN=Help Desk,OU=Groups,DC=example,DC=com')).toBeTruthy();
  expect(screen.getByText('An operator group alone does not let its members sign in')).toBeTruthy();
  const row = screen.getByRole('row', { name: /^Delete users/ });
  expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['Yes', 'No', 'No']);

  // The same group can be written as a SID here and as a DN there, so nothing is claimed.
  cleanup();
  answers['/api/setup/validate'] = () => Response.json({ ...CONFIG, roleGroups: { ...CONFIG.roleGroups, signIn: ['S-1-5-21-1-2-3-1108'] } });
  show('roles');
  expect(await screen.findByText('S-1-5-21-1-2-3-1108')).toBeTruthy();
  expect(screen.queryByText(/An operator group alone/)).toBeNull();

  cleanup();
  answers['/api/setup/validate'] = () => Response.json({ ...CONFIG, roleGroups: { ...CONFIG.roleGroups, signIn: [CONFIG.roleGroups.signIn[0], CONFIG.roleGroups.operator[0].toLowerCase()] } });
  show('roles');
  await waitFor(() => expect(screen.getAllByText('Domain Admins')).toHaveLength(2));
  expect(screen.queryByText(/An operator group alone/)).toBeNull();
});
