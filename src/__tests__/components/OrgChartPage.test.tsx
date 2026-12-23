import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { buildChart, openAtFirst } from '@/app/dashboard/org-chart/chart';
import { toUserRow } from '@/lib/types/dto';
import { installTopLayer } from '../helpers/top-layer';

vi.mock('next/navigation', () => import('../helpers/navigation'));
vi.mock('@/lib/hooks/use-session', () => ({ useSession: () => ({ user: { role: 'read_only' }, loading: false }) }));
vi.mock('@/lib/utils/csrf-client', async (original) => ({ ...(await original<object>()), csrfFetch: vi.fn() }));

import OrgChartPage from '@/app/dashboard/org-chart/page';
import { csrfFetch } from '@/lib/utils/csrf-client';

const dn = (name: string) => `CN=${name},OU=Staff,DC=example,DC=com`;
const person = (name: string, manager = '', more = {}) => ({
  dn: dn(name),
  displayName: name,
  samAccountName: name.toLowerCase(),
  manager: manager && dn(manager),
  userAccountControl: 512,
  ...more,
});
let people: ReturnType<typeof person>[];
let limited: boolean;
let asked: URLSearchParams[];

beforeAll(() => {
  installTopLayer();
  // jsdom has none.
  vi.stubGlobal('CSS', { escape: (text: string) => text.replace(/["\\]/g, '\\$&') });
});
beforeEach(() => {
  limited = false;
  asked = [];
  window.history.replaceState({}, '', '/dashboard/org-chart');
  people = [person('Eva'), person('Mara', 'Eva', { title: 'Engineer' }), person('Karl', 'Mara'), person('Liis', 'Eva'), person('Solo')];
  vi.mocked(csrfFetch).mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://x');
    if (url.pathname === '/api/ous') return Response.json({ items: [{ dn: 'OU=Staff,DC=example,DC=com', name: 'Staff' }], baseDN: 'DC=example,DC=com' });
    asked.push(url.searchParams);
    return Response.json({ items: people, total: people.length, page: 1, totalPages: 1, limited });
  });
});
afterEach(cleanup);

const show = (query = '') => {
  window.history.replaceState({}, '', `/dashboard/org-chart${query}`);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OrgChartPage />
    </QueryClientProvider>
  );
};
const inLines = (name: RegExp) => within(screen.getByRole('tree', { name: 'Reporting lines' })).queryByRole('treeitem', { name });

describe('org chart', () => {
  it('opens on the enabled users of the whole domain', async () => {
    show();
    expect(await screen.findByRole('treeitem', { name: 'Eva' })).toBeTruthy();
    expect(asked[0].get('enabled')).toBe('true');
    expect(asked[0].has('ou')).toBe(false);
    expect(screen.getByText('5 enabled users')).toBeTruthy();
    // Nobody above and nobody below: not a line of its own.
    expect(inLines(/Solo/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Solo' })).toBeTruthy();
  });

  it('keeps people whose managers form a loop', async () => {
    people = [person('Ann', 'Bob'), person('Bob', 'Ann')];
    show();
    expect(await screen.findByRole('treeitem', { name: 'Ann' })).toBeTruthy();
    expect(screen.getByRole('treeitem', { name: 'Bob' })).toBeTruthy();
  });

  it('selects with the card and closes a team only with its button', async () => {
    show();
    fireEvent.click(await screen.findByRole('treeitem', { name: /Mara/ }));
    const inspector = await screen.findByRole('complementary', { name: 'Mara' });
    expect(within(inspector).getByRole('link', { name: 'Open user' }).getAttribute('href')).toBe('/dashboard/users?id=mara');
    expect(window.location.search).toBe('?id=mara');
    expect(inLines(/Karl/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close the team of Mara, 1' }));
    expect(inLines(/Karl/)).toBeNull();
    // The manager in the inspector is a way up.
    fireEvent.click(within(inspector).getByRole('button', { name: 'Eva' }));
    expect(await screen.findByRole('complementary', { name: 'Eva' })).toBeTruthy();
  });

  it('walks by the lines with the arrow keys', async () => {
    show();
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    (await screen.findByRole('treeitem', { name: 'Eva' })).focus();
    const seen = ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowUp'].map((key) => {
      press(key);
      return document.activeElement!.getAttribute('aria-label');
    });
    expect(seen).toEqual(['Mara, Engineer', 'Karl', 'Mara, Engineer', 'Liis', 'Eva']);
    press(' ');
    expect(inLines(/Mara/)).toBeNull();
    press('Enter');
    expect(await screen.findByRole('complementary', { name: 'Eva' })).toBeTruthy();
  });

  it('finds people with the way up to the top', async () => {
    show('?search=karl');
    expect(await screen.findByText('1 of 5 enabled users')).toBeTruthy();
    expect(inLines(/Eva/)).toBeTruthy();
    expect(inLines(/Karl/)).toBeTruthy();
    expect(inLines(/Liis/)).toBeNull();
  });

  it('says when not everybody is in the chart, and when a person is not', async () => {
    limited = true;
    show('?id=nobody');
    expect(await screen.findByText(/only the first 5 enabled users are loaded/i)).toBeTruthy();
    expect(screen.getByText(/this account is not in the chart/i)).toBeTruthy();
  });

  it('offers no zoom when nobody has a manager', async () => {
    show();
    expect(await screen.findByRole('button', { name: 'Zoom in' })).toBeTruthy();
    cleanup();
    people = [person('Solo')];
    show();
    expect(await screen.findByText('No reporting lines yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });

  it('shows a failure and no empty chart', async () => {
    vi.mocked(csrfFetch).mockImplementation(async () => Response.json({ error: 'No answer', code: 'directory_unavailable' }, { status: 503 }));
    show();
    await waitFor(() => expect(screen.getByText('The org chart could not be loaded')).toBeTruthy());
    expect(screen.queryByText(/no enabled users/i)).toBeNull();
  });
});

describe('openAtFirst', () => {
  it('opens as many teams as fit side by side, and always the first', () => {
    const rows = [person('Top'), person('A', 'Top'), person('B', 'Top'), person('A1', 'A'), person('A2', 'A1'), person('B1', 'B'), person('B2', 'B1')].map(toUserRow);
    const { tops } = buildChart(rows);
    expect(openAtFirst(tops, 100)).toEqual(new Set([dn('Top')]));
    expect(openAtFirst(tops, 2000).size).toBe(5);
  });
});
