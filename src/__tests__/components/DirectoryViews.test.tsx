import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/components/ui/Toast';
import GroupsPage from '@/app/dashboard/groups/page';
import AddMemberModal from '@/app/dashboard/groups/AddMemberModal';
import StructurePage from '@/app/dashboard/structure/page';
import OrgChartPage from '@/app/dashboard/org-chart/page';

const fetchNextPage = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: 'admin' }, loading: false }),
}));
vi.mock('@/lib/query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/query')>()),
  useInfiniteGroups: () => ({
    data: { pages: [{ items: [{ dn: 'CN=Sales,DC=x', cn: 'Sales', groupType: '-2147483646' }], total: 1, totalIsEstimate: true }] },
    fetchNextPage,
    hasNextPage: true,
    isLoading: false,
    isFetchingNextPage: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

afterEach(cleanup);

const answer = (byPath: (url: string) => Response) =>
  vi.mocked(fetch).mockImplementation(async (input) => byPath(String(input)));

describe('directory views', () => {
  it('keeps loading pages under the scope filter instead of reporting no groups', async () => {
    answer(() => Response.json({ items: [] }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <GroupsPage />
        </ToastProvider>
      </QueryClientProvider>
    );
    fireEvent.change(screen.getByLabelText(/filter by scope/i), { target: { value: 'universal' } });
    await waitFor(() => expect(fetchNextPage).toHaveBeenCalled());
    expect(screen.queryByText(/no groups match/i)).toBeNull();
  });

  it('reports a failed member search as an error, not as no results', async () => {
    answer(() => new Response('{}', { status: 500 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<AddMemberModal isOpen onClose={vi.fn()} onAdd={vi.fn()} existingMembers={[]} />);
    fireEvent.change(screen.getByRole('textbox', { name: /search directory/i }), { target: { value: 'ad' } });
    expect(await screen.findByText('The directory search failed.')).toBeTruthy();
    expect(screen.queryByText('No results found')).toBeNull();
  });

  it('shows all child OUs of a node picked in the filtered tree', async () => {
    answer((url) =>
      url.includes('/contents')
        ? Response.json({ users: [], groups: [], computers: [] })
        : Response.json({
            baseDN: 'DC=example,DC=com',
            items: [
              { dn: 'OU=Staff,DC=example,DC=com', name: 'Staff' },
              { dn: 'OU=Sales,OU=Staff,DC=example,DC=com', name: 'Sales' },
            ],
          })
    );
    render(<StructurePage />);
    fireEvent.change(await screen.findByLabelText('Filter OUs'), { target: { value: 'staff' } });
    fireEvent.click(screen.getByText('Staff'));
    expect((await screen.findByRole('tab', { name: /child ous/i })).textContent).toContain('1');
  });

  it('keeps people whose managers form a loop', async () => {
    const person = (name: string, manager: string) => ({
      dn: `CN=${name},DC=x`,
      displayName: name,
      manager: `CN=${manager},DC=x`,
      enabled: true,
    });
    answer((url) =>
      url.includes('/api/ous')
        ? Response.json({ items: [{ dn: 'OU=Staff,DC=x', name: 'Staff' }] })
        : Response.json({ items: [person('Ann', 'Bob'), person('Bob', 'Ann')], total: 2 })
    );
    render(<OrgChartPage />);
    await screen.findByRole('option', { name: 'Staff' });
    fireEvent.change(screen.getByLabelText('Organizational unit'), { target: { value: 'OU=Staff,DC=x' } });
    expect(await screen.findByText('Ann')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
  });
});
