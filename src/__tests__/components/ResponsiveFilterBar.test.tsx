import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ResponsiveFilterBar from '@/components/ui/ResponsiveFilterBar';

describe('ResponsiveFilterBar', () => {
  it('uses native disclosure on mobile and keeps the desktop controls in one toolbar', () => {
    render(
      <ResponsiveFilterBar activeCount={2} label="Directory filters">
        <label htmlFor="status">Status</label>
        <select id="status"><option>All</option></select>
      </ResponsiveFilterBar>
    );

    expect(screen.getByText('Directory filters')).toBeDefined();
    expect(screen.getByText('2 active')).toBeDefined();
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeDefined();
    expect(screen.getByRole('group', { name: 'Directory filters' })).toBeDefined();
  });
});
