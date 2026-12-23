import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/components/ui/Toast';

const jane = {
  dn: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
  samAccountName: 'jane',
  userPrincipalName: 'jane@example.com',
  displayName: 'Jane Roe',
  givenName: 'Jane',
  sn: 'Roe',
  mail: 'jane@example.com',
  proxyAddresses: [],
  department: '',
  title: '',
  company: '',
  manager: '',
  telephoneNumber: '',
  mobile: '',
  streetAddress: '',
  l: '',
  st: '',
  postalCode: '',
  co: '',
  memberOf: ['CN=Domain Users,CN=Users,DC=example,DC=com'],
  userAccountControl: 512,
  enabled: true,
  passwordNeverExpires: false,
  mustChangePassword: false,
  lastLogon: '',
  whenCreated: '2024-01-01T09:00:00Z',
  pwdLastSet: '2026-07-01T08:43:21.000Z',
  accountExpires: null,
};

vi.mock('@/lib/hooks/use-session', () => ({
  useSession: () => ({ user: { role: session.role }, loading: false, error: null, refetch: vi.fn() }),
}));
const session = vi.hoisted(() => ({ role: 'admin' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/dashboard/users',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/query')>();
  return {
    ...actual,
    useInfiniteUsers: () => ({
      data: {
        pages: [
          {
            items: [jane],
            total: 1,
            page: 1,
            pageSize: 50,
            totalPages: 1,
          },
        ],
      },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isLoading: false,
      isFetchingNextPage: false,
      isError: false,
      refetch: vi.fn(),
    }),
  };
});

vi.mock('@/lib/utils/csrf-client', () => ({
  csrfFetch: vi.fn().mockImplementation((url: string) => {
    if (String(url).includes('/api/domains/suffixes')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(['example.com']) });
    }
    if (String(url).includes('/api/domains/password-policy')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ maxAgeDays: 42, minAgeDays: 1 }),
      });
    }
    if (String(url).includes('/api/groups')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) });
    }
    if (String(url).includes('/api/users')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  }),
  parseErrorResponse: vi.fn().mockResolvedValue('Request failed'),
}));

import UsersPage from '@/app/dashboard/users/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const fetchMock = vi.mocked(csrfFetch);
const defaultAnswers = fetchMock.getMockImplementation()!;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
  class IO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('IntersectionObserver', IO);
});

function renderUsers() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <UsersPage />
      </ToastProvider>
    </QueryClientProvider>
  );
}

function pickMenuItem(name: RegExp) {
  const items = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  const match = items.find((el) => name.test((el.textContent || '').trim()));
  if (!match) {
    throw new Error(
      `no menuitem matching ${name}: ${items.map((el) => (el.textContent || '').trim()).join(' | ')}`
    );
  }
  return match;
}

describe('Users row and bulk action menus', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    fetchMock.mockImplementation(defaultAnswers);
  });

  it('lists Edit, Member of, and Account and opens the editor on that tab', async () => {
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });

    expect(pickMenuItem(/^edit$/i)).toBeTruthy();
    expect(pickMenuItem(/member of/i)).toBeTruthy();
    expect(pickMenuItem(/^account$/i)).toBeTruthy();

    fireEvent.click(pickMenuItem(/^account$/i));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /^account/i, selected: true })).toBeTruthy();
    });
    expect(screen.getByText(/edit user/i)).toBeTruthy();
  });

  it('opens General from Edit and Member of from Member of', async () => {
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });

    fireEvent.click(pickMenuItem(/^edit$/i));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /^general/i, selected: true })).toBeTruthy();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /close/i, hidden: true })[0]);

    fireEvent.click(pickMenuItem(/member of/i));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /member of/i, selected: true })).toBeTruthy();
    });
  });

  it('still wires Reset password, Clone groups, Disable, and Delete to their actions', async () => {
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });

    fireEvent.click(pickMenuItem(/reset password/i));
    await waitFor(() => {
      expect(screen.getByText(/reset password — jane roe/i)).toBeTruthy();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /close/i, hidden: true })[0]);

    fireEvent.click(pickMenuItem(/clone groups/i));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /clone groups → jane roe/i })).toBeTruthy();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /close/i, hidden: true })[0]);

    fireEvent.click(pickMenuItem(/^disable$/i));
    await waitFor(() => {
      expect(screen.getByText(/disable account/i)).toBeTruthy();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /cancel/i, hidden: true })[0]);

    fireEvent.click(pickMenuItem(/^delete$/i));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /delete user\?/i })).toBeTruthy();
    });
  });

  it('shows only honest bulk actions — no Reset password stub', async () => {
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });

    fireEvent.click(screen.getAllByRole('checkbox', { name: /select row 1/i })[0]);

    const bulk = await screen.findByRole('region', { name: /bulk actions/i });
    expect(within(bulk).getByRole('button', { name: /^enable$/i })).toBeTruthy();
    expect(within(bulk).getByRole('button', { name: /^disable$/i })).toBeTruthy();
    expect(within(bulk).getByRole('button', { name: /^delete$/i })).toBeTruthy();
    expect(within(bulk).getByRole('button', { name: /^clear$/i })).toBeTruthy();
    expect(within(bulk).queryByRole('button', { name: /reset password/i })).toBeNull();
    expect(screen.queryByText(/not yet available/i)).toBeNull();
  });

  it('offers an operator no delete action', async () => {
    session.role = 'operator';
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });
    expect(() => pickMenuItem(/^delete$/i)).toThrow();
    session.role = 'admin';
  });

  it('drops the selection when the search changes, so hidden rows are never acted on', async () => {
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });
    fireEvent.click(screen.getAllByRole('checkbox', { name: /select row 1/i })[0]);
    await screen.findByRole('region', { name: /bulk actions/i });

    fireEvent.change(screen.getByRole('textbox', { name: /search users/i }), {
      target: { value: 'zz' },
    });
    await waitFor(() => expect(screen.queryByRole('region', { name: /bulk actions/i })).toBeNull());
  });

  const stubApi = (answer: (url: string, init?: RequestInit) => unknown) =>
    fetchMock.mockImplementation(async (input, init) => Response.json(answer(String(input), init)));

  it('confirms a delete, and asks for the name when the server finds a privileged account', async () => {
    const sent: unknown[] = [];
    stubApi((url, init) => {
      if (!url.includes('/api/users/bulk')) return { items: [] };
      const body = JSON.parse(String(init?.body));
      sent.push(body);
      return body.confirmName === 'jane'
        ? { summary: { success: 1, failed: 0 }, results: [{ user: jane.dn, success: true }] }
        : {
            summary: { success: 0, failed: 1 },
            results: [{ user: jane.dn, success: false, error: 'This is a privileged object. Type its name (jane) to confirm.' }],
          };
    });
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });
    fireEvent.click(pickMenuItem(/^delete$/i));
    fireEvent.click(await screen.findByRole('button', { name: /^delete user$/i, hidden: true }));

    fireEvent.change(await screen.findByPlaceholderText('jane'), { target: { value: 'jane' } });
    fireEvent.click(screen.getByRole('button', { name: /delete tier-0 user/i, hidden: true }));

    const request = { action: 'delete', ids: [jane.dn], confirm: true };
    await waitFor(() => expect(sent).toEqual([request, { ...request, confirmName: 'jane' }]));
  });

  it('shows why a single delete failed although the bulk route answered 200', async () => {
    stubApi(() => ({
      summary: { success: 0, failed: 1 },
      results: [{ user: jane.dn, success: false, error: 'Insufficient access rights' }],
    }));
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });
    fireEvent.click(pickMenuItem(/^delete$/i));
    await screen.findByRole('heading', { name: /delete user\?/i });
    fireEvent.click(screen.getByRole('button', { name: /^delete user$/i, hidden: true }));
    expect(await screen.findByText(/insufficient access rights/i)).toBeTruthy();
  });

  it('keeps the clone result, with its failures, open until Done', async () => {
    stubApi((url) =>
      url.includes('clone-groups')
        ? { added: [], skipped: [], failed: [{ dn: 'CN=Payroll,OU=Groups,DC=example,DC=com', error: 'denied by policy' }] }
        : {
            items: [
              {
                samAccountName: 'john',
                displayName: 'John Doe',
                memberOf: ['CN=Payroll,OU=Groups,DC=example,DC=com'],
              },
            ],
          }
    );
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });
    fireEvent.click(pickMenuItem(/clone groups/i));
    fireEvent.change(await screen.findByPlaceholderText(/search source user/i), {
      target: { value: 'john' },
    });
    fireEvent.click(await screen.findByText('John Doe', {}, { timeout: 2000 }));
    fireEvent.click(screen.getByRole('button', { name: /clone 1 group$/i, hidden: true }));
    expect(await screen.findByText(/denied by policy/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /done/i, hidden: true })).toBeTruthy();
  });

  it('offers Undo after disabling, which enables the account again', async () => {
    const sent: unknown[] = [];
    stubApi((url, init) => {
      if (init?.method === 'PUT') sent.push(JSON.parse(String(init.body)));
      return {};
    });
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });
    fireEvent.click(pickMenuItem(/^disable$/i));
    await screen.findByText(/disable account/i);
    const confirm = screen.getByRole('dialog');
    fireEvent.click(within(confirm).getByRole('button', { name: /^disable$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^undo$/i, hidden: true }));
    await waitFor(() => expect(sent).toEqual([{ enabled: false }, { enabled: true }]));
  });

  it('keeps the confirmation open while a delete is running', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockImplementation((url) =>
      String(url).includes('/api/users/bulk')
        ? new Promise<Response>((resolve) => { answer = resolve; })
        : Promise.resolve(Response.json({}))
    );
    renderUsers();
    await screen.findAllByRole('button', { name: /actions for jane roe/i });
    fireEvent.click(pickMenuItem(/^delete$/i));
    await screen.findByRole('heading', { name: /delete user\?/i });
    fireEvent.click(screen.getByRole('button', { name: /^delete user$/i }));
    await waitFor(() => expect(answer).toBeTruthy());

    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.getByRole('heading', { name: /delete user\?/i })).toBeTruthy();

    answer(Response.json({ summary: { success: 1, failed: 0 }, results: [{ user: jane.dn, success: true }] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
