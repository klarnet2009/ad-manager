import { beforeEach, describe, expect, it, vi } from 'vitest';

let pages: number[] = [];
let openPins = 0;
/** Tests replace these to hold the directory back. */
let beforePage: (page: number) => Promise<void> | void = () => {};
let beforePin: () => Promise<void> | void = () => {};
const pulls = vi.fn();
vi.mock('@/lib/ldap/connection-manager', () => ({
  LdapConnectionManager: {
    getInstance: () => ({
      getDiagnosticInfo: () => ({ poolSize: 4 }),
      acquirePinned: async () => {
        await beforePin();
        openPins++;
        return {
          release: () => { openPins--; },
          client: {
            async *searchPaginated() {
              let first = 0;
              for (const [page, size] of pages.entries()) {
                pulls();
                await beforePage(page);
                const start = first;
                yield { searchEntries: Array.from({ length: size }, (_, i) => ({ i: start + i })), searchReferences: [] };
                first += size;
              }
            },
          },
        };
      },
    }),
  },
}));

import { LDAPSearchLimits } from '@/lib/config';
import { invalidateDirectoryCache } from '@/lib/ldap/list-cache';
import { fetchProgressive } from '@/lib/ldap/progressive-search';

const options = {
  searchBase: 'DC=example,DC=test',
  filter: '(objectClass=user)',
  attributes: ['cn'],
  sortAttribute: 'cn',
  sortDescending: false,
  parse: (entry: { i: number }) => entry.i,
};

/** Block the first call of a hook until the returned function is called. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => { open = resolve; });
  let first = true;
  return {
    open,
    wait: () => {
      if (!first) return;
      first = false;
      return opened;
    },
  };
}

/** A write by anyone, and then a request for another list, which evicts the outdated states. */
async function evictByWrite(key: string) {
  invalidateDirectoryCache();
  await fetchProgressive(key, 1, options);
}

const numbers = (count: number) => Array.from({ length: count }, (_, i) => i);

describe('progressive search', () => {
  beforeEach(async () => {
    beforePage = () => {};
    beforePin = () => {};
    pages = [];
    await evictByWrite('reset');
    expect(openPins).toBe(0);
  });

  it('knows that a short page was the last one, so the total is exact', async () => {
    pages = [72];
    const result = await fetchProgressive('short', 50, options);
    expect(result.items).toHaveLength(72);
    expect(result.done).toBe(true);
    expect(openPins).toBe(0);
    expect(await fetchProgressive('short', 50, options)).toEqual(result);
  });

  it.each([200, 150])('stops at the limit of a list, with pages of %i entries', async (size) => {
    pages = Array.from({ length: 100 }, () => size);
    pulls.mockClear();
    const result = await fetchProgressive('limit', 1e9, options);
    expect(result.items).toEqual(numbers(LDAPSearchLimits.maxResults));
    expect(result.done).toBe(true);
    expect(pulls).toHaveBeenCalledTimes(Math.ceil(LDAPSearchLimits.maxResults / size));
    expect(openPins).toBe(0);
  });

  it('reads a list again that must be true now, but not twice for two people at once', async () => {
    vi.useFakeTimers();
    pages = [0];
    const live = { ...options, maxAgeMs: 2000 };
    expect((await fetchProgressive('live', 50, live)).items).toEqual([]);
    pages = [1];
    expect((await fetchProgressive('live', 50, live)).items).toEqual([]);
    vi.advanceTimersByTime(2500);
    expect((await fetchProgressive('live', 50, options)).items).toEqual([]);
    expect((await fetchProgressive('live', 50, live)).items).toEqual([0]);
    expect(openPins).toBe(0);
    vi.useRealTimers();
  });

  it('does not read ahead after a full page', async () => {
    pages = [200, 200, 5];
    pulls.mockClear();
    const result = await fetchProgressive('full', 50, options);
    expect(result.items).toHaveLength(200);
    expect(result.done).toBe(false);
    expect(pulls).toHaveBeenCalledTimes(1);
  });

  it('starts again when its state is evicted while it waits for a page', async () => {
    pages = [200, 200, 5];
    const held = gate();
    beforePage = (page) => (page === 1 ? held.wait() : undefined);

    const result = fetchProgressive('evicted', 401, options);
    await vi.waitFor(() => expect(pulls).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 5));
    await evictByWrite('other');
    held.open();

    expect((await result).items).toEqual(numbers(405));
    await evictByWrite('last');
    expect(openPins).toBe(1);
  });

  it('gives a connection back when its state is evicted before the connection is ready', async () => {
    pages = [5];
    const held = gate();
    beforePin = held.wait;

    const result = fetchProgressive('unpinned', 10, options);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await evictByWrite('other');
    held.open();

    expect((await result).items).toEqual(numbers(5));
    await evictByWrite('last');
    expect(openPins).toBe(0);
  });

  it('does not forget the new state that another request put under the same key', async () => {
    pages = [200, 200, 5];
    const held = gate();
    beforePage = (page) => (page === 1 ? held.wait() : undefined);

    const first = fetchProgressive('same', 401, options);
    await new Promise((resolve) => setTimeout(resolve, 5));
    invalidateDirectoryCache();
    const second = await fetchProgressive('same', 50, options);
    held.open();

    expect(second.items).toEqual(numbers(200));
    expect((await first).items).toEqual(numbers(405));
    await evictByWrite('last');
    expect(openPins).toBe(1);
  });
});
