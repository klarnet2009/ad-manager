import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import Input, { Textarea } from '@/components/ui/Input';
import Select from '@/components/ui/Select';

/**
 * iOS Safari zooms the whole page when a focused form control renders below
 * 16px, and the zoom is not undone on blur. Controls therefore ship at
 * `text-base` on mobile and drop to 14px (0.875rem) from `sm:` up.
 */
describe('form control text size', () => {
  it('renders the input at 16px on mobile and 14px from sm up', () => {
    render(<Input label="Display name" />);
    const input = screen.getByLabelText('Display name');

    expect(input.className).toContain('text-base');
    expect(input.className).toContain('sm:text-[0.875rem]');
  });

  it('renders the textarea at 16px on mobile and 14px from sm up', () => {
    render(<Textarea label="Description" />);
    const textarea = screen.getByLabelText('Description');

    expect(textarea.className).toContain('text-base');
    expect(textarea.className).toContain('sm:text-[0.875rem]');
  });

  it('renders the select at 16px on mobile and 14px from sm up', () => {
    render(
      <Select label="Scope">
        <option value="global">Global</option>
      </Select>
    );
    const select = screen.getByLabelText('Scope');

    expect(select.className).toContain('text-base');
    expect(select.className).toContain('sm:text-[0.875rem]');
  });
});

/**
 * A field error is already reachable through `aria-describedby`, which screen
 * readers announce when the control takes focus. Marking the same node
 * `role="alert"` announces it a second time the moment it renders.
 */
describe('field error announcement', () => {
  it('wires the input error through aria-describedby only', () => {
    render(<Input label="Username" error="Use only letters and numbers" />);
    const input = screen.getByLabelText('Username');

    expect(input.getAttribute('aria-invalid')).toBe('true');

    const describedBy = input.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();

    const error = document.getElementById(describedBy!.split(' ')[0]);
    expect(error?.textContent).toContain('Use only letters and numbers');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('wires the select error through aria-describedby only', () => {
    render(
      <Select label="Scope" error="Choose a scope">
        <option value="global">Global</option>
      </Select>
    );

    expect(screen.getByLabelText('Scope').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
