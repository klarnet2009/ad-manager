import { describe, it, expect } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import React from 'react';
import Button, { type ButtonVariant } from '@/components/ui/Button';
import { contrast, readTokens, resolveToken } from '../helpers/color';

/**
 * The solid button variants paint a filled background and put the label on top
 * of it. Whatever token they pick has to carry the label at AA (4.5:1) — a
 * button label is normal text.
 *
 * This reads the variant's own class list rather than a hardcoded table, so a
 * future variant that swaps in a lighter token fails here instead of shipping.
 */
const SOLID_VARIANTS: ButtonVariant[] = ['primary', 'danger', 'warning', 'success'];

const tokens = readTokens();

/** Pulls the resting background token out of `bg-[var(--token)]`. */
function backgroundToken(className: string): string | null {
  const match = className.match(/(?:^|\s)bg-\[var\((--[\w-]+)\)\]/);
  return match ? match[1] : null;
}

/** The solid variants all set an explicit `text-white`. */
function labelHex(className: string): string | null {
  if (/(?:^|\s)text-white(?:\s|$)/.test(className)) return '#ffffff';
  const match = className.match(/(?:^|\s)text-\[var\((--[\w-]+)\)\]/);
  return match ? resolveToken(match[1], 'light', tokens) : null;
}

describe('solid button label contrast', () => {
  it.each(SOLID_VARIANTS)('gives the %s button label AA contrast', (variant) => {
    cleanup();
    render(<Button variant={variant}>Confirm</Button>);
    const className = screen.getByRole('button', { name: 'Confirm' }).className;

    const bgToken = backgroundToken(className);
    expect(bgToken, `${variant} must paint a token background`).not.toBeNull();

    const label = labelHex(className);
    expect(label, `${variant} must set a resolvable label color`).not.toBeNull();

    // The palette steps are literal hex and identical in both appearances,
    // so one resolution covers light and dark alike.
    const bg = resolveToken(bgToken!, 'light', tokens);
    expect(bg, `${bgToken} must resolve`).not.toBeNull();

    expect(contrast(label!, bg!)).toBeGreaterThanOrEqual(4.5);
  });
});
