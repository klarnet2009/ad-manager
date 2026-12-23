import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import GroupsPage from '@/app/dashboard/groups/page';

// groupType flags: 0x80000000 security, 0x2 global, 0x8 universal.
const items = [
  { dn: 'CN=Sales,OU=Groups,DC=example,DC=com', cn: 'Sales', groupType: '-2147483646' },
  { dn: 'CN=Everyone Here,OU=Groups,DC=example,DC=com', cn: 'Everyone Here', groupType: '-2147483640', member: Array(1500).fill('CN=x'), memberIsPartial: true },
];

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/dashboard/groups',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: 'admin' }, loading: false }),
}));
vi.mock('@/lib/query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/query')>()),
  useInfiniteGroups: () => ({
    data: { pages: [{ items, total: 2 }] },
    fetchNextPage: vi.fn(),
    hasNextPage: false,
    isLoading: false,
    isFetchingNextPage: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })));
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

afterEach(cleanup);

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <GroupsPage />
      </ToastProvider>
    </QueryClientProvider>
  );

/** Answers every request and records those that go to `path`. */
function recordRequests(path: string, answer: unknown) {
  const sent: { url: string; method?: string; body?: unknown }[] = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('/api/auth/csrf')) return Response.json({ token: 't' });
    if (!url.includes(path)) return Response.json({ items: [] });
    sent.push({ url, method: init?.method, body: init?.body && JSON.parse(String(init.body)) });
    return Response.json(answer);
  });
  return sent;
}

const pickMenuItem = (name: string) => {
  const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((el) => el.textContent?.trim() === name);
  fireEvent.click(item!);
};

describe('groups row actions', () => {
  it('sends the confirmation with a delete', async () => {
    const sent = recordRequests('/api/groups/', { success: true });
    renderPage();
    pickMenuItem('Delete');
    fireEvent.click(await screen.findByRole('button', { name: /^delete group$/i, hidden: true }));
    await waitFor(() =>
      expect(sent).toEqual([
        { url: `/api/groups/${encodeURIComponent(items[0].dn)}`, method: 'DELETE', body: { confirm: true } },
      ])
    );
  });

  it('opens the editor with the full member list, not with that of the row', async () => {
    const member = ['CN=Not In The Row,OU=Staff,DC=example,DC=com'];
    recordRequests(`/api/groups/${encodeURIComponent(items[0].dn)}`, { ...items[0], member });
    renderPage();
    pickMenuItem('View members');
    expect(await screen.findByText('Not In The Row')).toBeTruthy();
  });
});

it('does not show the first 1500 members as the exact number', () => {
  renderPage();
  expect(screen.getAllByRole('button', { name: 'View and manage 1500+ members for Everyone Here' })[0].textContent).toBe('1500+');
  expect(screen.getAllByRole('button', { name: 'View and manage 0 members for Sales' })[0].textContent).toBe('0');
});

describe('groups selection', () => {
  it('select all takes only the rows the scope filter shows', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(/filter by scope/i), { target: { value: 'universal' } });
    fireEvent.click(screen.getAllByRole('checkbox', { name: /select all/i })[0]);

    const bulk = await screen.findByRole('region', { name: /bulk actions/i });
    expect(within(bulk).getByText(/^1 selected$/)).toBeTruthy();
  });
});
