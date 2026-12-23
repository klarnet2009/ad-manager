import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { csrfFetch } from '@/lib/utils/csrf-client';

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn() },
  user: { samAccountName: 'jane', displayName: 'Jane Roe', email: '', role: 'admin' },
  expiresAt: 0,
}));

vi.mock('next/navigation', () => ({ useRouter: () => mocks.router, usePathname: () => '/dashboard' }));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: mocks.user, loading: false, error: null, expiresAt: mocks.expiresAt, refetch: vi.fn() }),
  clearSessionCache: vi.fn(),
}));
vi.mock('@/lib/utils/csrf-client', () => ({ csrfFetch: vi.fn(), resetCsrfToken: vi.fn() }));
vi.mock('@/components/ui/ThemeToggle', () => ({ default: () => null }));
vi.mock('@/components/search/GlobalSearch', () => ({ default: () => null }));

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});
beforeEach(() => {
  mocks.router.push.mockReset();
  mocks.user.role = 'admin';
  mocks.expiresAt = Date.now() + 60_000;
});
afterEach(cleanup);

async function extend(status: number) {
  vi.mocked(csrfFetch).mockResolvedValue(Response.json({ error: 'x' }, { status }));
  render(
    <ToastProvider>
      <DashboardLayout>content</DashboardLayout>
    </ToastProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: /stay signed in/i, hidden: true }));
}

describe('navigation', () => {
  it.each([['admin', true], ['operator', true], ['read_only', false]])('for %s has the audit log: %s', (role, shown) => {
    mocks.user.role = role;
    render(
      <ToastProvider>
        <DashboardLayout>content</DashboardLayout>
      </ToastProvider>
    );
    expect(screen.queryByRole('link', { name: 'Audit log' }) !== null).toBe(shown);
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
  });
});

describe('extending the session', () => {
  it('keeps the person signed in when the directory cannot be asked', async () => {
    await extend(503);
    expect(await screen.findByText(/could not be extended/i)).toBeTruthy();
    expect(mocks.router.push).not.toHaveBeenCalled();
  });

  it('goes to the login page when the session is over', async () => {
    await extend(401);
    await waitFor(() => expect(mocks.router.push).toHaveBeenCalledWith('/login?redirect=%2Fdashboard'));
  });
});
