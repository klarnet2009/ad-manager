import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import React, { useEffect } from 'react';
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
