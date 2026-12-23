import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { fireEvent, render, screen, act } from '@testing-library/react';
import React, { useEffect } from 'react';
import { GlobalARIALiveRegions } from '@/components/accessibility';
import { ToastProvider, useToast, type ToastType } from '@/components/ui/Toast';

beforeAll(() => {
  // jsdom implements neither the Popover API (used to raise the toast stack
  // above open <dialog>s) nor rAF-driven layout; stub just enough to render.
  if (!HTMLElement.prototype.showPopover) {
    HTMLElement.prototype.showPopover = vi.fn();
    HTMLElement.prototype.hidePopover = vi.fn();
  }
});

/** Enqueues one toast on mount so the assertions run against a real provider. */
function Enqueue({
  type,
  message,
  action,
}: {
  type: ToastType;
  message: string;
  action?: { label: string; onClick: () => void };
}) {
  const { addToast } = useToast();
  useEffect(() => {
    addToast(type, message, action ? { action } : undefined);
  }, [addToast, type, message, action]);
  return null;
}

function renderToast(props: React.ComponentProps<typeof Enqueue>) {
  return render(
    <ToastProvider>
      <Enqueue {...props} />
    </ToastProvider>
  );
}

/** Advances past any plausible auto-dismiss window plus the exit animation. */
function advancePastAutoDismiss() {
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
}

describe('toast auto-dismiss', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps an error toast on screen until it is dismissed', () => {
    renderToast({ type: 'error', message: 'Unable to load users' });
    expect(screen.getByText('Unable to load users')).toBeTruthy();

    advancePastAutoDismiss();

    // An error is the user's only record of what failed; it must not expire.
    expect(screen.queryByText('Unable to load users')).not.toBeNull();
  });

  it('keeps a toast carrying an action on screen until it is dismissed', () => {
    renderToast({
      type: 'success',
      message: 'Group membership updated',
      action: { label: 'Undo', onClick: vi.fn() },
    });
    expect(screen.getByText('Group membership updated')).toBeTruthy();

    advancePastAutoDismiss();

    // Auto-dismissing would take the only path to the action with it.
    expect(screen.queryByText('Group membership updated')).not.toBeNull();
  });

  it('still auto-dismisses a plain success toast', () => {
    renderToast({ type: 'success', message: 'Settings saved' });
    expect(screen.getByText('Settings saved')).toBeTruthy();

    advancePastAutoDismiss();

    expect(screen.queryByText('Settings saved')).toBeNull();
  });
});

describe('Undo', () => {
  let add: ReturnType<typeof useToast>['addToast'];
  const Page = () => {
    const { addToast } = useToast();
    useEffect(() => {
      add = addToast;
    }, [addToast]);
    return null;
  };
  const show = (children?: React.ReactNode) => render(<ToastProvider><Page />{children}</ToastProvider>);
  const undoToast = (message: string, about: string, onClick = vi.fn()) => {
    act(() => add('success', message, { about: [about], action: { label: 'Undo', onClick } }));
    return onClick;
  };
  const pressCtrlZ = (target: Element = document.body) => fireEvent.keyDown(target, { key: 'z', ctrlKey: true });

  it('goes when the same object is changed again, and stays for other objects', () => {
    show();
    undoToast('Anna disabled', 'CN=Anna,DC=x');
    undoToast('Ben disabled', 'CN=Ben,DC=x');
    act(() => void window.dispatchEvent(new CustomEvent('app:directory-changed', { detail: ['cn=anna,dc=x'] })));
    expect(screen.queryByText('Anna disabled')).toBeNull();
    expect(screen.getByText('Ben disabled')).toBeTruthy();
  });

  it('runs with Ctrl Z, the newest first and each one once, but not from a field', () => {
    show(<><input aria-label="Phone" /><input type="checkbox" aria-label="Enforced" /></>);
    const first = undoToast('Anna disabled', 'a');
    const second = undoToast('Ben disabled', 'b');
    pressCtrlZ(screen.getByLabelText('Phone'));
    expect(second).not.toHaveBeenCalled();
    pressCtrlZ(screen.getByLabelText('Enforced'));
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    pressCtrlZ();
    pressCtrlZ();
    expect([first, second].map((undo) => undo.mock.calls.length)).toEqual([1, 1]);
  });

  it('waits longer for somebody who works with the keyboard', () => {
    vi.useFakeTimers();
    show();
    document.documentElement.dataset.input = 'key';
    act(() => add('success', 'Anna disabled', { isPersistent: false, duration: 8000, action: { label: 'Undo', onClick: vi.fn() } }));
    delete document.documentElement.dataset.input;
    act(() => void vi.advanceTimersByTime(15_000));
    expect(screen.getByText('Anna disabled')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(6_000));
    expect(screen.queryByText('Anna disabled')).toBeNull();
    vi.useRealTimers();
  });

  it('is announced once: by the live region of the page, or by the message where a dialog hides that region', async () => {
    const { container } = show(<GlobalARIALiveRegions />);
    undoToast('Anna disabled', 'a');
    const region = container.querySelector('#aria-live-polite')!;
    await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    expect(region.textContent).toBe('Anna disabled. Undo with Control Z.');
    expect(screen.getByText('Anna disabled', { selector: 'p' }).closest('[role="status"], [aria-live]')).toBeNull();

    const dialog = document.body.appendChild(document.createElement('dialog'));
    dialog.setAttribute('open', '');
    undoToast('Ben disabled', 'b');
    await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
    expect(region.textContent).toBe('');
    expect(screen.getByText('Ben disabled').closest('[role="status"]')).toBeTruthy();
    dialog.remove();
  });
});
