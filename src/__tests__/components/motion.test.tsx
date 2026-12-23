import { describe, it, expect } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import Button from '@/components/ui/Button';
import Input, { Textarea } from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Card from '@/components/ui/Card';

/**
 * Tailwind's `transition-*` utilities all write the same `transition-property`
 * declaration, so they do not compose. Worse, tailwind-merge treats them as one
 * conflict group and keeps only the last, so a control written as
 * `transition-colors transition-shadow transition-transform` reaches the DOM as
 * `transition-transform` alone — the other two never make it into the markup.
 *
 * The guard is therefore not "how many utilities" (twMerge always leaves one)
 * but "does the surviving one cover every property this control animates".
 */
const UTILITY_PROPERTIES: Record<string, string[]> = {
  'transition-colors': [
    'color',
    'background-color',
    'border-color',
    'outline-color',
    'text-decoration-color',
    'fill',
    'stroke',
  ],
  'transition-shadow': ['box-shadow'],
  'transition-opacity': ['opacity'],
  'transition-transform': ['transform', 'translate', 'scale', 'rotate'],
};

/** Properties the element's single transition utility actually covers. */
function animatedProperties(className: string): string[] {
  const classes = className.split(/\s+/).filter((c) => c && !c.includes(':'));

  const arbitrary = classes.find((c) => /^transition-\[.*\]$/.test(c));
  if (arbitrary) {
    return arbitrary
      .slice('transition-['.length, -1)
      .split(',')
      .map((p) => p.trim().replace(/_/g, '-'))
      .filter(Boolean);
  }

  return classes.flatMap((c) => UTILITY_PROPERTIES[c] ?? []);
}

function classOf(el: Element): string {
  return el.getAttribute('class') ?? '';
}

describe('transition coverage', () => {
  function renderAll() {
    cleanup();
    render(
      <>
        <Button variant="primary">Confirm</Button>
        <Input label="Name" />
        <Textarea label="Notes" />
        <Select label="Scope">
          <option value="a">A</option>
        </Select>
      </>
    );
  }

  it('Button animates its hover background, hover shadow and press scale', () => {
    renderAll();
    const covered = animatedProperties(classOf(screen.getByRole('button', { name: 'Confirm' })));

    // hover:bg-*, hover:shadow-md and active:scale-[0.96] are all declared.
    expect(covered).toContain('background-color');
    expect(covered).toContain('box-shadow');
    expect(covered).toContain('scale');
  });

  it.each([
    ['Input', 'Name'],
    ['Textarea', 'Notes'],
    ['Select', 'Scope'],
  ])('%s animates its border colour and focus ring', (_name, label) => {
    renderAll();
    const covered = animatedProperties(classOf(screen.getByLabelText(label)));

    // hover:border-* / focus:border-* and focus:shadow-[var(--shadow-focus)].
    expect(covered).toContain('border-color');
    expect(covered).toContain('box-shadow');
  });

  it('interactive Card animates its hover shadow and lift', () => {
    cleanup();
    render(
      <Card interactive data-testid="card">
        Body
      </Card>
    );
    const covered = animatedProperties(classOf(screen.getByTestId('card')));

    // hover:shadow-md and hover:-translate-y-0.5.
    expect(covered).toContain('box-shadow');
    expect(covered).toContain('translate');
  });
});

/**
 * `duration-fast` is not a Tailwind utility and no `@theme` block maps the
 * project's duration tokens into the framework, so the class emits nothing and
 * every transition silently falls back to Tailwind's 150ms default — which also
 * means the reduced-motion override that zeroes those tokens never applies.
 */
describe('motion duration tokens', () => {
  const SRC = path.resolve(__dirname, '../..');

  function walk(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      if (entry === '__tests__' || entry === 'node_modules') continue;
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full, out);
      else if (/\.(tsx?|css)$/.test(entry)) out.push(full);
    }
    return out;
  }

  it('never uses the bare duration-fast/normal/slow classes', () => {
    // `duration-[var(--duration-fast)]` is the supported form and must not match.
    const bare = /(?:^|["'\s])duration-(fast|normal|slow|slower)(?=["'\s]|$)/;

    const offenders = walk(SRC)
      .filter((file) => bare.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC, file).replace(/\\/g, '/'));

    expect(offenders).toEqual([]);
  });
});
