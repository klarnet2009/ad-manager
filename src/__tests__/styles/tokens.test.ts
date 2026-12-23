import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { contrast, readTokens, resolveToken } from '../helpers/color';

const SEMANTIC_VARIANTS = ['success', 'warning', 'error', 'info'] as const;

/**
 * The token layer is pure CSS, so neither `tsc` nor `eslint` can see a
 * `var(--color-success-800)` that was never defined. CSS resolves such a
 * reference as invalid-at-computed-value-time, which silently drops the whole
 * declaration and falls the property back to `inherit` — badges lose their
 * variant color, status dots become transparent. These tests are the only
 * guard against that class of regression.
 */
const tokensPath = path.resolve(__dirname, '../../styles/tokens.css');
// Comments in this file cite token names as prose (e.g. "don't use --color-X-50
// directly"); blank them out so only real declarations and real var() calls are
// scanned, while keeping line numbers intact for the failure message.
const tokens = readFileSync(tokensPath, 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  (comment) => comment.replace(/[^\n]/g, ' ')
);

/** Custom properties declared anywhere in the token layer. */
function definedTokens(css: string): Set<string> {
  return new Set(
    Array.from(css.matchAll(/^\s*(--[\w-]+)\s*:/gm), (m) => m[1])
  );
}

/** Custom properties consumed via var() anywhere in the token layer. */
function referencedTokens(css: string): Map<string, number> {
  const refs = new Map<string, number>();
  const lines = css.split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (!refs.has(m[1])) refs.set(m[1], i + 1);
    }
  });
  return refs;
}

describe('design tokens', () => {
  it('defines every custom property it references', () => {
    const defined = definedTokens(tokens);
    const referenced = referencedTokens(tokens);

    const missing = Array.from(referenced.entries())
      .filter(([name]) => !defined.has(name))
      .map(([name, line]) => `${name} (tokens.css:${line})`);

    expect(missing).toEqual([]);
  });

  it('gives every semantic color ramp the steps its badge and tint tokens consume', () => {
    const defined = definedTokens(tokens);
    // 100/500 back the surfaces, 200/300/400/700/800 back text, borders and dots.
    const requiredSteps = [100, 200, 300, 400, 500, 600, 700, 800];

    const gaps: string[] = [];
    for (const ramp of ['success', 'warning', 'error', 'info']) {
      for (const step of requiredSteps) {
        const name = `--color-${ramp}-${step}`;
        if (!defined.has(name)) gaps.push(name);
      }
    }

    expect(gaps).toEqual([]);
  });
});

/**
 * `Alert` renders its title — not just its icon — in
 * `--color-tint-{variant}-text` on `--color-tint-{variant}-bg`
 * (src/components/ui/Alert.tsx). At 14px/600 that is normal text under WCAG,
 * so the pair owes 4.5:1. Only the light branch is asserted here: the dark
 * surface is a `color-mix()` over the card, which this parser cannot evaluate.
 * Dark measures 11.05–14.93:1 in a browser.
 */
describe('tinted surface text contrast', () => {
  const tokens = readTokens();

  it.each(SEMANTIC_VARIANTS)(
    'gives the %s alert title AA contrast in light mode',
    (variant) => {
      const text = resolveToken(`--color-tint-${variant}-text`, 'light', tokens);
      const bg = resolveToken(`--color-tint-${variant}-bg`, 'light', tokens);

      expect(text, `--color-tint-${variant}-text must resolve`).not.toBeNull();
      expect(bg, `--color-tint-${variant}-bg must resolve`).not.toBeNull();
      expect(contrast(text!, bg!)).toBeGreaterThanOrEqual(4.5);
    }
  );
});

/**
 * A text field's boundary is what identifies it as a control, so WCAG 1.4.11
 * asks for 3:1 against the field background. `--color-border-primary` is the
 * divider token (1.18:1) and must not be darkened to serve this role — hence a
 * dedicated control token.
 */
describe('control boundary contrast', () => {
  const tokens = readTokens();

  it.each(['light', 'dark'] as const)(
    'gives the control border 3:1 against the field background in %s mode',
    (appearance) => {
      const border = resolveToken('--color-border-control', appearance, tokens);
      const bg = resolveToken('--color-bg-primary', appearance, tokens);

      expect(border, '--color-border-control must be defined').not.toBeNull();
      expect(bg).not.toBeNull();
      expect(contrast(border!, bg!)).toBeGreaterThanOrEqual(3);
    }
  );
});
