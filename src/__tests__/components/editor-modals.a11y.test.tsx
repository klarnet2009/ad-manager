import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import React from 'react';
import ComputerEditModal from '@/app/dashboard/computers/ComputerEditModal';
import GroupEditModal from '@/app/dashboard/groups/GroupEditModal';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

beforeEach(() => {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: () => Promise.resolve({ items: [] }),
  } as unknown as Response);
});

const computer = { name: 'PC01', description: '', location: '', managedBy: '', memberOf: [] } as any;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/**
 * A hand-rolled `<textarea>` or `<select>` with a `<label>` that has no
 * `htmlFor`, above a control with no `id` and no `aria-label`, is anonymous to
 * screen readers and voice control. It also has no `aria-invalid` path, and
 * small text makes iOS Safari zoom the page on focus.
 *
 * The shared `Input`/`Textarea`/`Select` solve all of this, so the guard is
 * that these controls are reachable by name and carry the 16px mobile size.
 */
describe('editor modals use the shared form primitives', () => {
  it('names the description field on the computer editor', () => {
    render(<ComputerEditModal isOpen onClose={() => {}} computer={computer} onSave={() => {}} />);

    expect(screen.getByRole('textbox', { name: /description/i })).toBeTruthy();
  });

  it('names the description, type and scope fields on the group editor', () => {
    render(<GroupEditModal isOpen onClose={() => {}} group={null as any} onSave={() => {}} isNew />);

    expect(screen.getByRole('textbox', { name: /description/i })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /group type/i })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /group scope/i })).toBeTruthy();
  });

  it.each([
    ['ComputerEditModal', () => <ComputerEditModal isOpen onClose={() => {}} computer={computer} onSave={() => {}} />],
    ['GroupEditModal', () => <GroupEditModal isOpen onClose={() => {}} group={null as any} onSave={() => {}} isNew />],
  ])('leaves no unnamed control in %s', (_name, renderModal) => {
    cleanup();
    render(renderModal());

    const nameless = Array.from(document.querySelectorAll('textarea, select, input')).filter((el) => {
      if (el.getAttribute('aria-label') || el.getAttribute('title')) return false;
      if (el.closest('label')) return false;
      const id = (el as HTMLElement).id;
      return !(id && document.querySelector(`label[for="${id}"]`));
    });

    expect(nameless.map((el) => el.outerHTML.slice(0, 100))).toEqual([]);
  });

  it.each([
    ['ComputerEditModal', () => <ComputerEditModal isOpen onClose={() => {}} computer={computer} onSave={() => {}} />],
    ['GroupEditModal', () => <GroupEditModal isOpen onClose={() => {}} group={null as any} onSave={() => {}} isNew />],
  ])('renders every control in %s at 16px on mobile', (_name, renderModal) => {
    cleanup();
    render(renderModal());

    // iOS Safari zooms the page when a focused control is under 16px and never
    // zooms back out. The shared components ship `text-base sm:text-sm`.
    const tooSmall = Array.from(document.querySelectorAll('textarea, select, input'))
      .filter((el) => (el as HTMLInputElement).type !== 'checkbox')
      .filter((el) => {
        const cls = el.getAttribute('class') || '';
        return !/(^|\s)text-base(\s|$)/.test(cls);
      });

    expect(tooSmall.map((el) => el.outerHTML.slice(0, 100))).toEqual([]);
  });
});
