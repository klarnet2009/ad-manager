import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import React from 'react';
import DashboardPage from '@/app/dashboard/page';

const csrfFetch = vi.fn();
vi.mock('@/lib/utils/csrf-client', () => ({
  csrfFetch: (...args: unknown[]) => csrfFetch(...args),
}));

let role = 'admin';
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({
    user: { samAccountName: 'admin', displayName: 'Admin', email: '', role },
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const now = new Date().toISOString();
const activity = (id: string, fields: Record<string, string | boolean>) => ({
  id, timestamp: now, user: 'Anna', action: 'login', resource: 'system Anna', severity: 'info', ...fields,
});
const STATS = {
  domain: 'corp.local',
  directoryReachable: true,
  totalUsers: 10,
  enabledUsers: 8,
  disabledUsers: 2,
  totalGroups: 4,
  organizationalUnits: 3,
  securityAlertCount: 0,
  securityAlerts: [] as { timestamp: string }[],
  recentActivity: [] as unknown[],
};
const NO_EXPIRY = { items: [], total: 0, totalIsEstimate: false };

function answer(stats: ReturnType<typeof jsonResponse>, expiring = jsonResponse(NO_EXPIRY)) {
  csrfFetch.mockImplementation(async (url: string) => (url.startsWith('/api/users/expiring') ? expiring : stats));
}

describe('Dashboard home', () => {
  beforeEach(() => {
    role = 'admin';
    answer(jsonResponse(STATS));
  });

  afterEach(() => {
    cleanup();
    csrfFetch.mockReset();
  });

  it('names the domain and links every figure to its list', async () => {
    render(<DashboardPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'corp.local' })).toBeTruthy();
    expect(screen.getAllByText('Directory reachable').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Enabled users\s*8/ }).getAttribute('href')).toBe('/dashboard/users?status=enabled');
    expect(screen.getByRole('link', { name: /Disabled users\s*2/ }).getAttribute('href')).toBe('/dashboard/users?status=disabled');
    expect(await screen.findByText('Nothing needs attention')).toBeTruthy();
    // The header already has a search.
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('lists what needs attention with a link to the exact list', async () => {
    answer(
      jsonResponse({ ...STATS, securityAlertCount: 9, securityAlerts: [{ timestamp: now }, { timestamp: '2020-01-01T00:00:00Z' }] }),
      jsonResponse({ items: [], total: 100, totalIsEstimate: true })
    );
    render(<DashboardPage />);

    const critical = await screen.findByRole('link', { name: /1 critical event in the last 7 days/ });
    expect(critical.getAttribute('href')).toBe('/dashboard/audit?severity=critical');
    const passwords = screen.getByRole('link', { name: /At least 100 passwords expired or expiring within 7 days/ });
    expect(passwords.getAttribute('href')).toBe('/dashboard/passwords?days=7');
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });

  it('does not report good news when a check failed', async () => {
    answer(jsonResponse(STATS), jsonResponse({ error: 'x' }, 500));
    render(<DashboardPage />);

    expect(await screen.findByText('Password expiry could not be checked')).toBeTruthy();
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });

  it('tells recent activity in sentences and folds repeats', async () => {
    answer(
      jsonResponse({
        ...STATS,
        recentActivity: [
          activity('5', { action: 'user deleted', resource: 'user Bob Smith', success: false }),
          activity('4', { action: 'user created', resource: 'user Bob Smith' }),
          activity('3', {}),
          activity('2', {}),
        ],
      })
    );
    render(<DashboardPage />);

    const failed = await screen.findByRole('link', { name: /Anna could not delete user Bob Smith/ });
    expect(failed.getAttribute('href')).toBe('/dashboard/audit?id=5');
    expect(screen.getByRole('link', { name: /Anna created user Bob Smith/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Anna signed in 2 times/ })).toBeTruthy();
  });

  it('shows a person without audit access no activity instead of an empty log', async () => {
    role = 'read_only';
    answer(jsonResponse({ ...STATS, securityAlertCount: null }));
    render(<DashboardPage />);

    expect(await screen.findByText('Nothing needs attention')).toBeTruthy();
    expect(screen.queryByText(/critical events/)).toBeNull();
    expect(screen.queryByText('Recent activity')).toBeNull();
  });

  it('treats a failed stats fetch as unreachable, not as loading', async () => {
    answer(jsonResponse({ error: 'LDAP unavailable', domain: 'corp.local', directoryReachable: false }, 500));
    render(<DashboardPage />);

    expect(await screen.findByText('Directory is not answering')).toBeTruthy();
    expect(screen.getAllByText('Directory unreachable').length).toBeGreaterThan(0);
    expect(screen.getByText('Activity is unavailable while the directory is unreachable.')).toBeTruthy();
    expect(screen.getAllByText('—')).toHaveLength(4);
    expect(screen.queryByText('Nothing needs attention')).toBeNull();
  });
});
