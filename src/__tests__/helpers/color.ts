/**
 * Colour helpers for token tests.
 *
 * The token layer is plain CSS, so no TypeScript tool can see a contrast
 * regression in it. These helpers parse `tokens.css`, resolve `var()` chains
 * and `light-dark()` branches, and compute WCAG 2.1 contrast so tests can
 * assert on rendered pairs.
 *
 * Limitation: `color-mix()` is not evaluated. It appears only in the dark
 * branch of the badge/tint surfaces, which composite over the card background
 * and are measured in a browser instead. `resolveToken` returns null there so
 * callers can skip rather than assert on a wrong value.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export type Appearance = 'light' | 'dark';

const TOKENS_PATH = path.resolve(__dirname, '../../styles/tokens.css');

/** Strips comments while preserving line structure. */
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
}

/**
 * All custom-property declarations outside media queries, last one wins. The
 * media queries hold overrides for other settings, such as more contrast, and
 * would hide a weak default.
 */
export function readTokens(cssPath: string = TOKENS_PATH): Map<string, string> {
  const css = stripComments(readFileSync(cssPath, 'utf8')).replace(/^@media[\s\S]*?^\}/gm, '');
  const tokens = new Map<string, string>();
  for (const m of css.matchAll(/^\s*(--[\w-]+)\s*:\s*([^;]+);/gm)) {
    tokens.set(m[1], m[2].trim());
  }
  return tokens;
}

/** Splits `a, b` at top level, ignoring commas nested in parentheses. */
function splitTopLevel(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of input) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Resolves a token to a `#rrggbb` string for the given appearance.
 * Returns null when the value depends on `color-mix()` or is otherwise not a
 * literal colour.
 */
export function resolveToken(
  name: string,
  appearance: Appearance,
  tokens: Map<string, string> = readTokens(),
  seen = new Set<string>()
): string | null {
  if (seen.has(name)) return null;
  seen.add(name);

  const raw = tokens.get(name);
  if (raw === undefined) return null;
  return resolveValue(raw, appearance, tokens, seen);
}

function resolveValue(
  raw: string,
  appearance: Appearance,
  tokens: Map<string, string>,
  seen: Set<string>
): string | null {
  const value = raw.trim();

  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    const [, r, g, b] = value.match(/^#(.)(.)(.)$/i)!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (value.startsWith('color-mix(')) return null;

  const lightDark = value.match(/^light-dark\(([\s\S]+)\)$/);
  if (lightDark) {
    const branches = splitTopLevel(lightDark[1]);
    if (branches.length !== 2) return null;
    return resolveValue(branches[appearance === 'light' ? 0 : 1], appearance, tokens, seen);
  }

  const varRef = value.match(/^var\(\s*(--[\w-]+)\s*\)$/);
  if (varRef) return resolveToken(varRef[1], appearance, tokens, new Set(seen));

  return null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** WCAG 2.1 contrast ratio, rounded to two decimals. */
export function contrast(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexToRgb(hexA));
  const l2 = relativeLuminance(hexToRgb(hexB));
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  return Math.round(ratio * 100) / 100;
}
