import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { returnFocusToList } from '@/lib/utils/return-focus';

const SEARCH = '<input id="search" aria-keyshortcuts="/">';
const ROWS = '<table role="grid"><tbody><tr id="row" tabindex="0"></tr></tbody></table>';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

it.each([
  ['the row of the list', SEARCH + ROWS, false, 'row'],
  ['the search when the last row is gone', SEARCH, false, 'search'],
  ['the page on a touch screen, where the search would open the keyboard', SEARCH, true, 'main-content'],
  ['the page when there is no list', '', false, 'main-content'],
])('goes to %s', (_name, content, isTouch, id) => {
  vi.stubGlobal('matchMedia', () => ({ matches: isTouch }));
  document.body.innerHTML = `<main id="main-content" tabindex="-1">${content}</main>`;
  returnFocusToList();
  vi.runAllTimers();
  expect(document.activeElement?.id).toBe(id);
});
