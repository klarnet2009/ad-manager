import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React, { Suspense, act } from 'react';
import GPOLinkModal from '@/components/policies/GPOLinkModal';
import GPODetailPage from '@/app/dashboard/policies/[id]/page';
import EditGPOPage from '@/app/dashboard/policies/[id]/edit/page';
import { ToastProvider } from '@/components/ui/Toast';
import PoliciesPage from '@/app/dashboard/policies/page';
import PoliciesByOUPage from '@/app/dashboard/policies/by-ou/page';
import SettingsPage from '@/app/dashboard/settings/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const router = vi.hoisted(() => ({ push: () => {}, replace: () => {} }));
vi.mock('next/navigation', () => ({
  useRouter: () => router, // stable, as in Next
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: 'admin' }, loading: false }),
}));
vi.mock('@/components/ui/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', setTheme: vi.fn() }),
}));
vi.mock('@/lib/utils/csrf-client', () => ({ csrfFetch: vi.fn() }));

const fetchMock = vi.mocked(csrfFetch);
const OU = 'OU=Sales,DC=example,DC=com';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
  Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => fetchMock.mockReset());

describe('policies, settings', () => {
  it('keeps the chosen OU when linking fails', async () => {
    fetchMock.mockImplementation(async () => Response.json({ items: [{ dn: OU, name: 'Sales' }] }));
    const onSave = vi.fn(); // the page swallows the error and leaves the dialog open
    render(<GPOLinkModal isOpen onClose={() => {}} gpo={{ id: '1', name: 'P', distinguishedName: 'CN=1' }} onSave={onSave} />);
    fireEvent.click(await screen.findByText('Sales'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Link GPO' })));
    expect(screen.getByRole('treeitem').getAttribute('aria-selected')).toBe('true');
  });

  it('shows links that could not be read as unknown, and does not offer to link', async () => {
    const policy = (id: string, gpoLinks: unknown) => ({ id, name: `Policy ${id}`, status: 'All Enabled', gpoLinks });
    fetchMock.mockImplementation(async (url) =>
      Response.json(url === '/api/gpo' ? { items: [policy('1', null), policy('2', [])] } : policy('1', null))
    );
    const list = render(<PoliciesPage />);
    expect((await screen.findAllByText('Unknown')).length).toBe(screen.getAllByText('Not linked').length);
    fireEvent.click(screen.getAllByRole('button', { name: 'Actions for Policy 1' })[0]);
    const item = screen.getAllByRole('menuitem', { name: 'Link to OU', hidden: true })[0];
    expect((item as HTMLButtonElement).disabled).toBe(true);
    list.unmount();

    await act(async () => {
      render(
        <Suspense>
          <GPODetailPage params={Promise.resolve({ id: '1' })} />
        </Suspense>
      );
    });
    fireEvent.click(await screen.findByRole('tab', { name: 'Linked OUs' }));
    expect(await screen.findByText('The links could not be read')).toBeTruthy();
    expect(screen.queryByText('Not linked')).toBeNull();
  });

  it('warns when a policy change was saved but could not be read again', async () => {
    const link = { targetDN: OU, targetName: 'Sales', targetType: 'ou', enabled: true, enforced: false, order: 1 };
    fetchMock.mockImplementation(async (_url, init) =>
      Response.json(
        init?.method
          ? { success: true, data: null, warnings: ['It could not be read again'] }
          : { id: '1', name: 'P', status: 'All Enabled', gpoLinks: [link] }
      )
    );
    const show = (page: React.ReactNode) => act(async () => render(<ToastProvider><Suspense>{page}</Suspense></ToastProvider>));

    const detail = await show(<GPODetailPage params={Promise.resolve({ id: '1' })} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Linked OUs' }));
    fireEvent.click((await screen.findAllByRole('switch'))[0]);
    expect(await screen.findByText('Link updated, but: It could not be read again')).toBeTruthy();
    detail.unmount();

    await show(<EditGPOPage params={Promise.resolve({ id: '1' })} />);
    fireEvent.submit((await screen.findByDisplayValue('P')).closest('form')!);
    expect(await screen.findByText('Group Policy updated, but: It could not be read again')).toBeTruthy();
    expect(screen.queryByText('Group Policy updated')).toBeNull();
  });

  it('shows an error by OU when the links could not be read', async () => {
    fetchMock.mockImplementation(async () => Response.json({ success: false, error: 'x' }, { status: 500 }));
    render(<PoliciesByOUPage />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('No linked policies')).toBeNull();
  });

  it('asks for the history once when loading it fails', async () => {
    fetchMock.mockImplementation(async (url) =>
      String(url).endsWith('/history')
        ? Response.json({ error: 'nope' }, { status: 500 })
        : Response.json({ id: '1', name: 'P', status: 'All Enabled', gpoLinks: [] })
    );
    await act(async () => {
      render(
        <Suspense>
          <GPODetailPage params={Promise.resolve({ id: '1' })} />
        </Suspense>
      );
    });
    fireEvent.click(await screen.findByRole('tab', { name: 'History' }));
    await screen.findByText('nope');
    await new Promise((r) => setTimeout(r, 100));
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/history'))).toHaveLength(1);
  });

  it('offers no password policy form when the policy cannot be loaded', async () => {
    fetchMock.mockImplementation(async (url) =>
      String(url).includes('local-password-policy') ? Response.json({}, { status: 500 }) : Response.json({})
    );
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('tab', { name: 'Password policy' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Save policy' })).toBeNull();
  });
});
