import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import NewGroupDialog from '@/components/groups/NewGroupDialog';
import NewUserDialog from '@/components/users/NewUserDialog';
import { ToastProvider } from '@/components/ui/Toast';
import { installTopLayer } from '../helpers/top-layer';

beforeAll(installTopLayer);
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DIALOGS: [string, ReactElement][] = [
  ['New group', <NewGroupDialog key="group" isOpen onClose={() => {}} onCreated={() => {}} />],
  ['New user', <NewUserDialog key="user" isOpen onClose={() => {}} canSetGroups onOpenUser={() => {}} />],
];

/**
 * A field without a name is anonymous to screen readers and voice control, and a
 * field below 16px makes iOS Safari zoom the page. The shared fields solve both.
 */
describe('dialogs that create something use the shared fields', () => {
  const fields = (dialog: ReactElement) => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>{dialog}</ToastProvider>
      </QueryClientProvider>
    );
    return [...document.querySelectorAll<HTMLInputElement>('dialog textarea, dialog select, dialog input')];
  };

  it.each(DIALOGS)('leaves no unnamed control in %s', (_name, dialog) => {
    const nameless = fields(dialog).filter((el) => !el.getAttribute('aria-label') && !el.labels?.length);
    expect(nameless.map((el) => el.outerHTML.slice(0, 100))).toEqual([]);
  });

  it.each(DIALOGS)('renders every control in %s at 16px on a phone', (_name, dialog) => {
    const tooSmall = fields(dialog).filter((el) => !['checkbox', 'radio'].includes(el.type) && !/(^|\s)text-base(\s|$)/.test(el.className));
    expect(tooSmall.map((el) => el.outerHTML.slice(0, 100))).toEqual([]);
  });

  it('names the type and the scope of a new group', () => {
    fields(DIALOGS[0][1]);
    expect(screen.getByRole('radiogroup', { name: 'Type' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Scope' })).toBeTruthy();
  });
});
