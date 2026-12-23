import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AddMemberModal from '@/app/dashboard/groups/AddMemberModal';
import React from 'react';

// Polyfill HTMLDialogElement for jsdom
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

describe('AddMemberModal Component', () => {
  const mockOnClose = vi.fn();
  const mockOnAdd = vi.fn();
  const existingMembers: string[] = ['CN=Existing User,CN=Users,DC=domain,DC=local'];

  const mockUsersData = {
    items: [
      {
        dn: 'CN=User A,CN=Users,DC=domain,DC=local',
        cn: 'User A',
        samAccountName: 'usera',
        displayName: 'User A',
        mail: 'usera@domain.local',
      },
    ],
  };

  const mockComputersData = {
    items: [
      {
        dn: 'CN=Computer B,CN=Computers,DC=domain,DC=local',
        cn: 'Computer B',
        name: 'Computer B',
        samAccountName: 'computerb$',
      },
    ],
  };

  const mockGroupsData = {
    items: [
      {
        dn: 'CN=Group C,CN=Groups,DC=domain,DC=local',
        cn: 'Group C',
        samAccountName: 'groupc',
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/users')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockUsersData),
        } as Response);
      }
      if (url.includes('/api/computers')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockComputersData),
        } as Response);
      }
      if (url.includes('/api/groups')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockGroupsData),
        } as Response);
      }
      return Promise.reject(new Error('Unknown API endpoint'));
    });
  });

  it('renders modal controls and title when isOpen is true', () => {
    render(
      <AddMemberModal
        isOpen={true}
        onClose={mockOnClose}
        onAdd={mockOnAdd}
        existingMembers={existingMembers}
      />
    );

    expect(screen.getByText('Add members to group')).toBeDefined();
    expect(screen.getByPlaceholderText('Search directory')).toBeDefined();
    expect(screen.getByText('Users')).toBeDefined();
    expect(screen.getByText('Computers')).toBeDefined();
    expect(screen.getByText('Groups')).toBeDefined();
  });

  it('gives the search field an accessible name', () => {
    render(
      <AddMemberModal
        isOpen={true}
        onClose={mockOnClose}
        onAdd={mockOnAdd}
        existingMembers={existingMembers}
      />
    );

    // A placeholder disappears on input and is not an accessible name, so the
    // field must be reachable by name for screen-reader and voice-control users.
    expect(screen.getByRole('textbox', { name: /search directory/i })).toBeDefined();
  });

  it('enforces that at least one category filter pill remains active', async () => {
    render(
      <AddMemberModal
        isOpen={true}
        onClose={mockOnClose}
        onAdd={mockOnAdd}
        existingMembers={existingMembers}
      />
    );

    const userPill = screen.getByText('Users');
    const computerPill = screen.getByText('Computers');
    const groupPill = screen.getByText('Groups');

    // Turn off Computers and Groups
    fireEvent.click(computerPill);
    fireEvent.click(groupPill);

    // Clicking Users (the last active category) should not turn it off
    fireEvent.click(userPill);

    // Enter search text to trigger fetch and check the fetch URL
    const searchInput = screen.getByPlaceholderText('Search directory');
    fireEvent.change(searchInput, { target: { value: 'test' } });

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    // Verify it only called /api/users
    const calledUrl = (global.fetch as any).mock.calls[0][0];
    expect(calledUrl).toContain('/api/users');
    expect(calledUrl).not.toContain('/api/computers');
    expect(calledUrl).not.toContain('/api/groups');
  });

  it('fetches only the active categories, combines results, and sorts alphabetically', async () => {
    render(
      <AddMemberModal
        isOpen={true}
        onClose={mockOnClose}
        onAdd={mockOnAdd}
        existingMembers={existingMembers}
      />
    );

    // Initial load has user, computer, and group selected
    const searchInput = screen.getByPlaceholderText('Search directory');
    fireEvent.change(searchInput, { target: { value: 'test' } });

    // Wait for the mock debounce timeout (300ms) + resolve fetch calls
    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    const calls = (global.fetch as any).mock.calls.map((c: any) => c[0]);
    expect(calls.some((url: string) => url.includes('/api/users'))).toBe(true);
    expect(calls.some((url: string) => url.includes('/api/computers'))).toBe(true);
    expect(calls.some((url: string) => url.includes('/api/groups'))).toBe(true);

    // Combined results: User A, Computer B, Group C.
    // Alphabetically: Computer B (C), Group C (G), User A (U).
    // Let's verify they are listed in order
    await waitFor(() => {
      expect(screen.getByText('Computer B')).toBeDefined();
      expect(screen.getByText('Group C')).toBeDefined();
      expect(screen.getByText('User A')).toBeDefined();
    });

    const itemElements = screen.getAllByRole('button');
    // Find the rendered search items. The list buttons start with isMember checks.
    // Computer B, Group C, User A should appear in alphabetical order.
    const itemTexts = itemElements
      .map((el) => el.textContent || '')
      .filter((text) => text.includes('computerb$') || text.includes('groupc') || text.includes('usera'));

    expect(itemTexts[0]).toContain('Computer B');
    expect(itemTexts[1]).toContain('Group C');
    expect(itemTexts[2]).toContain('User A');
  });

  it('allows selecting items and clicking Add selected stages them via onAdd and closes immediately', async () => {
    render(
      <AddMemberModal
        isOpen={true}
        onClose={mockOnClose}
        onAdd={mockOnAdd}
        existingMembers={existingMembers}
      />
    );

    const searchInput = screen.getByPlaceholderText('Search directory');
    fireEvent.change(searchInput, { target: { value: 'test' } });

    await waitFor(() => {
      expect(screen.getByText('Computer B')).toBeDefined();
      expect(screen.getByText('Group C')).toBeDefined();
    });

    // Select Computer B and Group C
    const compButton = screen.getByText('Computer B').closest('button');
    const groupButton = screen.getByText('Group C').closest('button');

    if (compButton) fireEvent.click(compButton);
    if (groupButton) fireEvent.click(groupButton);

    // Verify selected count is shown on button
    const addButton = screen.getByText(/Add selected/);
    expect(addButton.textContent).toContain('Add selected (2)');

    // Click Add selected
    fireEvent.click(addButton);

    expect(mockOnAdd).toHaveBeenCalledWith([
      'CN=Computer B,CN=Computers,DC=domain,DC=local',
      'CN=Group C,CN=Groups,DC=domain,DC=local',
    ]);

    // No fake "Added to group" success screen — nothing is written to AD yet.
    // The selections become green pending rows in the group editor and are
    // committed on Save; this modal just closes right away.
    expect(screen.queryByText(/Added to group/)).toBeNull();
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('identifies existing members case-insensitively', async () => {
    const lowercaseExistingMembers = ['cn=user a,cn=users,dc=domain,dc=local'];
    render(
      <AddMemberModal
        isOpen={true}
        onClose={mockOnClose}
        onAdd={mockOnAdd}
        existingMembers={lowercaseExistingMembers}
      />
    );

    const searchInput = screen.getByPlaceholderText('Search directory');
    fireEvent.change(searchInput, { target: { value: 'test' } });

    await waitFor(() => {
      expect(screen.getByText('User A')).toBeDefined();
    });

    const userAButton = screen.getByText('User A').closest('button');
    expect(userAButton?.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Already a member')).toBeDefined();
  });
});

