import { describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import Button, { type ButtonVariant } from '@/components/ui/Button';
import { contrast, readTokens, resolveToken, type Appearance } from '../helpers/color';

/**
 * The solid button variants paint a filled background and put the label on top
 * of it. Whatever token they pick has to carry the label at AA (4.5:1), in both
 * themes: the ink of the primary button changes sides with the theme.
 *
 * This reads the variant's own class list rather than a hardcoded table, so a
 * future variant that swaps in a lighter token fails here instead of shipping.
 */
const SOLID_VARIANTS: ButtonVariant[] = ['primary', 'danger'];

const tokens = readTokens();

/** Pulls the resting background token out of `bg-[var(--token)]`. */
function backgroundToken(className: string): string | null {
  const match = className.match(/(?:^|\s)bg-\[var\((--[\w-]+)\)\]/);
  return match ? match[1] : null;
}

function labelHex(className: string, appearance: Appearance): string | null {
  if (/(?:^|\s)text-white(?:\s|$)/.test(className)) return '#ffffff';
  const match = className.match(/(?:^|\s)text-\[var\((--[\w-]+)\)\]/);
  return match ? resolveToken(match[1], appearance, tokens) : null;
}

describe('solid button label contrast', () => {
  it.each(SOLID_VARIANTS.flatMap((variant) => (['light', 'dark'] as const).map((appearance) => [variant, appearance] as const)))(
    'gives the %s button label AA contrast in %s mode',
    (variant, appearance) => {
      cleanup();
      render(<Button variant={variant}>Confirm</Button>);
      const className = screen.getByRole('button', { name: 'Confirm' }).className;

      const bgToken = backgroundToken(className);
      expect(bgToken, `${variant} must paint a token background`).not.toBeNull();

      const label = labelHex(className, appearance);
      expect(label, `${variant} must set a resolvable label color`).not.toBeNull();

      const bg = resolveToken(bgToken!, appearance, tokens);
      expect(bg, `${bgToken} must resolve`).not.toBeNull();

      expect(contrast(label!, bg!)).toBeGreaterThanOrEqual(4.5);
    }
  );
});

describe('a button that cannot be used', () => {
  it('stays reachable and says why, but does nothing', () => {
    cleanup();
    const onClick = vi.fn();
    render(<Button disabledReason="Only administrators can do this" onClick={onClick}>Delete</Button>);
    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('ignores a second click while it works', () => {
    cleanup();
    const onClick = vi.fn();
    render(<Button isLoading onClick={onClick}>Save</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
