import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import Button from '@/components/ui/Button';
import SegmentedControl from '@/components/ui/SegmentedControl';
import Tooltip from '@/components/ui/Tooltip';

beforeAll(() => {
  HTMLElement.prototype.showPopover ??= vi.fn();
  HTMLElement.prototype.hidePopover ??= vi.fn();
});
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const enter = (name: string) => fireEvent.pointerEnter(screen.getByRole('button', { name }).parentElement!);
const leave = (name: string) => fireEvent.pointerLeave(screen.getByRole('button', { name }).parentElement!);

describe('Tooltip', () => {
  it('waits for the first one and shows the next at once', () => {
    render(
      <>
        <Tooltip content="Choose columns"><button>Columns</button></Tooltip>
        <Tooltip content="Export as CSV"><button>Export</button></Tooltip>
      </>
    );
    enter('Columns');
    tick(200);
    expect(screen.queryByText('Choose columns')).toBeNull();
    tick(300);
    expect(screen.getByText('Choose columns').hasAttribute('data-instant')).toBe(false);

    leave('Columns');
    enter('Export');
    tick(0);
    expect(screen.getByText('Export as CSV').hasAttribute('data-instant')).toBe(true);
  });

  it('describes the control itself, and not twice when the name says the same', () => {
    render(
      <>
        <Tooltip content="Only administrators can do this" delay={0}><button>Delete</button></Tooltip>
        <Tooltip content="Export" delay={0}><button aria-label="Export" /></Tooltip>
      </>
    );
    enter('Delete');
    tick(1);
    const id = screen.getByRole('button', { name: 'Delete' }).getAttribute('aria-describedby');
    expect(document.getElementById(id!)?.textContent).toBe('Only administrators can do this');
    leave('Delete');
    expect(screen.getByRole('button', { name: 'Delete' }).hasAttribute('aria-describedby')).toBe(false);

    enter('Export');
    tick(1);
    expect(screen.getByRole('button', { name: 'Export' }).hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('a button that is off for a reason', () => {
  it('says the reason on a tap until the next tap elsewhere, and does nothing else', () => {
    const onClick = vi.fn();
    render(<Button disabledReason="Demote the domain controller first" onClick={onClick}>Delete</Button>);
    const button = screen.getByRole('button', { name: 'Delete' });
    fireEvent.pointerDown(button, { pointerType: 'touch' });
    fireEvent.click(button);
    const id = button.getAttribute('aria-describedby');
    expect(document.getElementById(id!)?.textContent).toBe('Demote the domain controller first');
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(button.hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('SegmentedControl', () => {
  it('is one named group of radio buttons', () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl aria-label="Theme" value="light" onValueChange={onValueChange} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
    );
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Light' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(onValueChange).toHaveBeenCalledWith('dark');
  });
});
