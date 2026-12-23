import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import React from 'react';
import GlobalSearch from '@/components/search/GlobalSearch';
import { csrfFetch } from '@/lib/utils/csrf-client';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/utils/csrf-client', () => ({
  csrfFetch: vi.fn(async () => Response.json({ error: 'down' }, { status: 500 })),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

afterEach(cleanup);

describe('global search', () => {
  it('reports a failed search instead of "no results"', async () => {
    const { container } = render(<GlobalSearch isOpen onClose={vi.fn()} />);
    fireEvent.change(container.querySelector('input')!, { target: { value: 'jane' } });

    expect((await screen.findByRole('alert', {}, { timeout: 2000 })).textContent).toMatch(/search failed/i);
    expect(screen.queryByText(/no results found/i)).toBeNull();
  });

  it('marks disabled accounts and does not cut off computers behind users and groups', async () => {
    const list = (name: string, extra = {}) =>
      Array.from({ length: 10 }, (_, i) => ({ dn: `CN=${name}${i}`, id: `CN=${name}${i}`, cn: `${name}${i}`, ...extra }));
    vi.mocked(csrfFetch).mockImplementation(async (url) =>
      Response.json({
        items: String(url).includes('/users')
          ? list('user', { userAccountControl: 514 })
          : list(String(url).includes('/groups') ? 'group' : 'pc'),
      })
    );
    const { container } = render(<GlobalSearch isOpen onClose={vi.fn()} />);
    fireEvent.change(container.querySelector('input')!, { target: { value: 'an' } });

    expect(await screen.findByRole('option', { name: /user0.*disabled/i }, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByRole('option', { name: /pc9/ })).toBeTruthy();
  });
});
