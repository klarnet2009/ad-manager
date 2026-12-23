import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mayLeave } from '@/components/layout/leave';
import { useSelection } from '@/hooks/useSelection';
import { requestLeave, useUnsavedGuard } from '@/hooks/useUnsavedGuard';

const setup = (initial: { dirty: boolean; busy?: boolean }) => {
  const onDiscard = vi.fn();
  const hook = renderHook((props: { dirty: boolean; busy?: boolean }) => useUnsavedGuard({ ...props, onDiscard }), { initialProps: initial });
  return { ...hook, onDiscard };
};

describe('useUnsavedGuard', () => {
  it('lets go at once when nothing was changed', () => {
    const { result } = setup({ dirty: false });
    const go = vi.fn();
    act(() => requestLeave(go));
    expect(result.current.leave(go)).toBe(true);
    expect(go).toHaveBeenCalledTimes(2);
  });

  it('keeps the action until the person decides', () => {
    const { result, onDiscard } = setup({ dirty: true });
    const go = vi.fn();
    act(() => requestLeave(go));
    expect(result.current.asking).toBe(true);
    act(() => result.current.keep());
    expect(result.current.asking).toBe(false);
    expect(go).not.toHaveBeenCalled();

    act(() => requestLeave(go));
    act(() => result.current.discard());
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('goes on after a save that was made while the question was open', () => {
    const { result, rerender } = setup({ dirty: true });
    const go = vi.fn();
    act(() => void result.current.leave(go));
    rerender({ dirty: true, busy: true });
    expect(go).not.toHaveBeenCalled();
    rerender({ dirty: false, busy: false });
    expect(go).toHaveBeenCalledTimes(1);
    expect(result.current.asking).toBe(false);
  });

  it('lets nothing leave and asks nothing while a save is running', () => {
    const { result } = setup({ dirty: true, busy: true });
    expect(mayLeave(() => {})).toBe(false);
    expect(result.current.asking).toBe(false);
  });

  it('catches a click on a link and follows it after Discard', () => {
    const followed = vi.fn((e: React.MouseEvent) => e.preventDefault());
    // The guard is about plain links too, so this is not a Next <Link>.
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    render(<a href="/dashboard/groups" onClick={followed}>Groups</a>);
    const { result } = setup({ dirty: true });
    fireEvent.click(screen.getByText('Groups'));
    expect(followed).not.toHaveBeenCalled();
    act(() => result.current.discard());
    expect(followed).toHaveBeenCalledTimes(1);
  });

  it('answers only for the editor on top', () => {
    const below = setup({ dirty: true });
    const above = setup({ dirty: true });
    act(() => requestLeave(() => {}));
    expect([below.result.current.asking, above.result.current.asking]).toEqual([false, true]);
  });

  it('asks the browser to confirm closing the tab', () => {
    const { unmount } = setup({ dirty: true });
    const close = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(close()).toBe(true);
    unmount();
    expect(close()).toBe(false);
  });
});

describe('useSelection', () => {
  it('is emptied when the filters change', () => {
    const { result, rerender } = renderHook(({ key }) => useSelection(key), { initialProps: { key: 'a' } });
    act(() => result.current.add(['1', '2', '3']));
    act(() => result.current.toggle('2'));
    act(() => result.current.remove(['3']));
    expect([...result.current.ids]).toEqual(['1']);
    rerender({ key: 'b' });
    expect(result.current.count).toBe(0);
  });
});
