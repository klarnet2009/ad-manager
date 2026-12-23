/**
 * `next/navigation` that follows `window.history`, as Next.js does:
 *
 *   vi.mock('next/navigation', () => import('../helpers/navigation'));
 *
 * Set the start with `window.history.replaceState({}, '', '/dashboard/users?status=disabled')`.
 */
import { useSyncExternalStore } from 'react';
import { vi } from 'vitest';

const CHANGED = 'test:url';
for (const name of ['pushState', 'replaceState'] as const) {
  const original = window.history[name].bind(window.history);
  window.history[name] = (...args) => {
    original(...args);
    window.dispatchEvent(new Event(CHANGED));
  };
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener('popstate', listener);
  };
}

export const router = {
  push: vi.fn((url: string) => window.history.pushState({}, '', url)),
  replace: vi.fn((url: string) => window.history.replaceState({}, '', url)),
  back: vi.fn(() => window.history.back()),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};

export const useRouter = () => router;
export const usePathname = () => useSyncExternalStore(subscribe, () => window.location.pathname);
export const useSearchParams = () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search));
