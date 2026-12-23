import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import GroupEditModal from '@/app/dashboard/groups/GroupEditModal';
import React from 'react';

vi.mock('@/app/dashboard/groups/AddMemberModal', () => {
  return {
    default: ({ isOpen, onAdd, onClose }: any) => {
      if (!isOpen) return null;
      return (
        <div data-testid="mock-add-member-modal">
          <button data-testid="add-btn" onClick={() => onAdd(['CN=User 3,OU=Users,DC=domain,DC=local'])}>Add User 3</button>
          <button data-testid="add-btn-lowercase" onClick={() => onAdd(['cn=user 1,ou=users,dc=domain,dc=local'])}>Add User 1 Lowercase</button>
          <button onClick={onClose}>Close</button>
        </div>
      );
    }
  };
});

// Polyfill HTMLDialogElement for jsdom
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

describe('GroupEditModal Component Optimization', () => {
  const mockOnClose = vi.fn();
  const mockOnSave = vi.fn();

  const mockGroup = {
    id: 'CN=Test Group,OU=Groups,DC=domain,DC=local',
    cn: 'Test Group',
    name: 'Test Group',
    description: 'Test Description',
    groupType: 'Security' as const,
    groupScope: 'Global' as const,
    mail: 'testgroup@domain.local',
    managedBy: '',
    members: [
      'CN=User 1,OU=Users,DC=domain,DC=local',
      'CN=User 2,OU=Users,DC=domain,DC=local'
    ],
    memberOf: [],
    notes: '',
    whenCreated: '2026-06-04T00:00:00Z',
    whenChanged: '2026-06-04T00:00:00Z',
  };

  const resolveCallCount = { count: 0 };
  const lastResolvePayload = { dns: [] as string[] };

  beforeEach(() => {
    vi.clearAllMocks();
    resolveCallCount.count = 0;
    lastResolvePayload.dns = [];

    global.fetch = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/auth/csrf')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ token: 'dummy-token' }),
        } as Response);
      }
      if (url.includes('/api/users/resolve')) {
        resolveCallCount.count++;
        const body = init?.body ? JSON.parse(init.body as string) : { dns: [] };
        lastResolvePayload.dns = body.dns;

        // Mock return payload based on requested DNs
        const items = body.dns.map((dn: string) => {
          const name = dn.split(',')[0].replace('CN=', '');
          return {
            dn,
            displayName: `${name} FullName`,
            samAccountName: name.toLowerCase().replace(' ', ''),
            sAMAccountName: name.toLowerCase().replace(' ', ''),
            mail: `${name.toLowerCase().replace(' ', '')}@domain.local`,
            type: 'user',
          };
        });

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ items }),
        } as Response);
      }
      if (url.includes('/api/groups')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, dn: 'CN=Test Group,OU=Groups,DC=domain,DC=local' }),
        } as Response);
      }
      return Promise.reject(new Error('Unknown API endpoint'));
    });
  });

  it('initially fetches all members when switching to the Members tab', async () => {
    render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    expect(membersTab).toBeDefined();
    fireEvent.click(membersTab!);

    // Wait for the details to fetch and display
    await waitFor(() => {
      expect(screen.getByText('User 1 FullName')).toBeDefined();
      expect(screen.getByText('User 2 FullName')).toBeDefined();
    });

    expect(resolveCallCount.count).toBe(1);
    expect(lastResolvePayload.dns).toContain('CN=User 1,OU=Users,DC=domain,DC=local');
    expect(lastResolvePayload.dns).toContain('CN=User 2,OU=Users,DC=domain,DC=local');
  });

  it('performs incremental fetching when adding a new member', async () => {
    const { rerender } = render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('User 1 FullName')).toBeDefined();
    });

    expect(resolveCallCount.count).toBe(1);

    // Rerender with an added member
    const updatedGroup = {
      ...mockGroup,
      members: [
        ...mockGroup.members,
        'CN=User 3,OU=Users,DC=domain,DC=local'
      ]
    };

    rerender(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={updatedGroup}
        onSave={mockOnSave}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('User 3 FullName')).toBeDefined();
    });

    // The fetch should only be for User 3 (the new DN), not User 1 and User 2.
    expect(resolveCallCount.count).toBe(2);
    expect(lastResolvePayload.dns).toEqual(['CN=User 3,OU=Users,DC=domain,DC=local']);
  });

  it('does not trigger fetch when a member is removed (performs client-side filtering)', async () => {
    const { rerender } = render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('User 1 FullName')).toBeDefined();
      expect(screen.getByText('User 2 FullName')).toBeDefined();
    });

    expect(resolveCallCount.count).toBe(1);

    // Rerender with a removed member (User 2 removed)
    const updatedGroup = {
      ...mockGroup,
      members: [
        'CN=User 1,OU=Users,DC=domain,DC=local'
      ]
    };

    rerender(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={updatedGroup}
        onSave={mockOnSave}
      />
    );

    await waitFor(() => {
      expect(screen.queryByText('User 2 FullName')).toBeNull();
      expect(screen.getByText('User 1 FullName')).toBeDefined();
    });

    // No additional API call should have been made for resolution
    expect(resolveCallCount.count).toBe(1);
  });

  it('clears memberDetails state when the modal closes', async () => {
    const { rerender } = render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('User 1 FullName')).toBeDefined();
    });

    // Close the modal
    rerender(
      <GroupEditModal
        isOpen={false}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Re-open the modal - it should reload/re-fetch or have cleared details
    rerender(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch back to Members tab
    const membersTabsNew = screen.getAllByRole('tab');
    const membersTabNew = membersTabsNew.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTabNew!);

    // A new fetch should occur because closing the modal cleared the cache
    await waitFor(() => {
      expect(resolveCallCount.count).toBe(2);
    });
  });

  it('clears memberDetails state when the target group changes', async () => {
    const { rerender } = render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('User 1 FullName')).toBeDefined();
    });

    expect(resolveCallCount.count).toBe(1);

    // Change target group to another group
    const anotherGroup = {
      ...mockGroup,
      id: 'CN=Another Group,OU=Groups,DC=domain,DC=local',
      cn: 'Another Group',
      name: 'Another Group',
      members: [
        'CN=User 1,OU=Users,DC=domain,DC=local'
      ]
    };

    rerender(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={anotherGroup}
        onSave={mockOnSave}
      />
    );

    // The component should clear the previous memberDetails cache.
    // Switching to Members tab of the new group triggers a fetch. Since cached details were cleared,
    // it will fetch details again.
    await waitFor(() => {
      expect(resolveCallCount.count).toBe(2);
    });
  });

  it('supports pending member additions with correct styles and badges', async () => {
    render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('User 1 FullName')).toBeDefined();
    });

    // Click Add Members to open mock modal
    fireEvent.click(screen.getByText('Add members'));

    // Trigger mock addition of User 3
    fireEvent.click(screen.getByTestId('add-btn'));

    // Verify it is displayed in pending addition state
    await waitFor(() => {
      // It should trigger fetch for User 3
      expect(screen.getByText('User 3 FullName')).toBeDefined();
    });

    // Check success badge in Group Members header (Adds count is 1)
    expect(screen.getByText('Group members (3)')).toBeDefined();
    
    // Check "New - will be added on save" label
    expect(screen.getByText('New - will be added on save')).toBeDefined();
  });

  it('supports pending member removals, undoing removals, and correct styles/badges', async () => {
    render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('User 2 FullName')).toBeDefined();
    });

    // Remove User 2 (index 1 or finding the buttons)
    // Find all remove buttons
    const removeButtons = screen.getAllByTitle('Remove member');
    // Click the second remove button (corresponds to User 2)
    fireEvent.click(removeButtons[1]);

    // Check count badge (Group members (1)) and that the name has line-through style
    expect(screen.getByText('Group members (1)')).toBeDefined();
    expect(screen.getByText('Will be removed on save')).toBeDefined();

    // No confirm modal is shown
    expect(screen.queryByText('Remove Member?')).toBeNull();

    // Click "Undo" to restore
    const undoButton = screen.getByTitle('Undo removal');
    fireEvent.click(undoButton);

    // Verify it is restored
    expect(screen.queryByText('Will be removed on save')).toBeNull();
    expect(screen.getByText('Group members (2)')).toBeDefined();
  });

  it('saves changes correctly persisting the membership diff', async () => {
    render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={mockGroup}
        onSave={mockOnSave}
      />
    );

    // Switch to Members tab
    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('User 1 FullName')).toBeDefined();
    });

    // Remove User 2
    const removeButtons = screen.getAllByTitle('Remove member');
    fireEvent.click(removeButtons[1]);

    // Add User 3
    fireEvent.click(screen.getByText('Add members'));
    fireEvent.click(screen.getByTestId('add-btn'));

    await waitFor(() => {
      expect(screen.getByText('User 3 FullName')).toBeDefined();
    });

    // Click "Save Changes"
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() => {
      // It should make post/delete calls to api/groups
      expect(global.fetch).toHaveBeenCalled();
    });

    // Check POST/DELETE calls for membership diff
    const fetchCalls = (global.fetch as any).mock.calls;
    
    // There should be a POST to members with User 3
    const hasPostMember = fetchCalls.some(([url, init]: any) => 
      url.includes('/api/groups/CN%3DTest%20Group%2COU%3DGroups%2CDC%3Ddomain%2CDC%3Dlocal/members') && 
      init?.method === 'POST' &&
      JSON.parse(init.body).memberDn === 'CN=User 3,OU=Users,DC=domain,DC=local'
    );
    expect(hasPostMember).toBe(true);

    // There should be a DELETE with User 2
    const hasDeleteMember = fetchCalls.some(([url, init]: any) => 
      url.includes('/api/groups/CN%3DTest%20Group%2COU%3DGroups%2CDC%3Ddomain%2CDC%3Dlocal/members') && 
      url.includes('memberDn=CN%3DUser%202%2COU%3DUsers%2CDC%3Ddomain%2CDC%3Dlocal') &&
      init?.method === 'DELETE'
    );
    expect(hasDeleteMember).toBe(true);

    // onSave should be called with final list: User 1 and User 3
    expect(mockOnSave).toHaveBeenCalledWith(expect.objectContaining({
      members: [
        'CN=User 1,OU=Users,DC=domain,DC=local',
        'CN=User 3,OU=Users,DC=domain,DC=local'
      ]
    }), []);
  });

  it('identifies and handles pending additions/removals case-insensitively', async () => {
    const groupWithUppercaseMember = {
      ...mockGroup,
      members: ['CN=USER 1,OU=USERS,DC=DOMAIN,DC=LOCAL']
    };
    render(
      <GroupEditModal
        isOpen={true}
        onClose={mockOnClose}
        group={groupWithUppercaseMember}
        onSave={mockOnSave}
      />
    );

    const membersTabs = screen.getAllByRole('tab');
    const membersTab = membersTabs.find(tab => tab.textContent?.includes('Members'));
    fireEvent.click(membersTab!);

    await waitFor(() => {
      expect(screen.getByText('USER 1 FullName')).toBeDefined();
    });

    // Remove User 1
    const removeButtons = screen.getAllByTitle('Remove member');
    fireEvent.click(removeButtons[0]);

    expect(screen.getByText('Will be removed on save')).toBeDefined();

    // Re-add User 1 via lowercase DN
    fireEvent.click(screen.getByText('Add members'));
    fireEvent.click(screen.getByTestId('add-btn-lowercase'));

    // It should un-remove User 1, so the "Will be removed on save" label should disappear
    expect(screen.queryByText('Will be removed on save')).toBeNull();

    // Try adding User 1 again when it is already a member (and not removed). It should not add it to pendingMemberAdds.
    // Verify the total display count remains 1, since only User 1 is there
    expect(screen.getByText('Group members (1)')).toBeDefined();
  });
});
