import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import PasswordExpiryPage from '@/app/dashboard/passwords/page';

const jane = {
  dn: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
  samAccountName: 'jane',
  displayName: 'Jane Roe',
  mail: 'jane@example.com',
  userAccountControl: 512,
  enabled: true,
  pwdLastSet: '2026-07-01T08:43:21.000Z',
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/dashboard/passwords',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: 'admin' }, loading: false }),
}));
vi.mock('@/lib/query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/query')>()),
  useInfiniteExpiringPasswords: () => ({
    data: { pages: [{ items: [jane], total: 1 }] },
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isLoading: false,
    isFetchingNextPage: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/lib/utils/csrf-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  csrfFetch: vi.fn(async (url: string) =>
    url.endsWith('/reset-password')
      ? Response.json({ success: true })
      : Response.json({ maxAgeDays: 90 })
  ),
}));

beforeAll(() => {
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText: vi.fn(async () => {}) } }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

describe('password expiry reset', () => {
  it('keeps the generated password on screen until Done', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <PasswordExpiryPage />
        </ToastProvider>
      </QueryClientProvider>
    );
    const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) =>
      /reset password/i.test(el.textContent || '')
    );
    fireEvent.click(item!);
    const dialog = await screen.findByRole('dialog');
    const password = (within(dialog).getByLabelText('New password') as HTMLInputElement).value;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset and copy' }));

    await screen.findByText(password);
    fireEvent.click(await screen.findByRole('button', { name: 'Copied' }));
    fireEvent.click(screen.getByRole('button', { name: /done/i }));
    await waitFor(() => expect(screen.queryByText(password)).toBeNull());
  });
});
