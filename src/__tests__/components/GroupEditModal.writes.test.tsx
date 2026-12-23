import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import GroupEditModal from '@/app/dashboard/groups/GroupEditModal';
import { toGroupRow } from '@/app/dashboard/groups/group-row';

vi.mock('@/lib/utils/csrf-client', () => ({
  csrfFetch: vi.fn(),
  parseErrorResponse: vi.fn().mockResolvedValue('Member could not be removed'),
}));
import { csrfFetch } from '@/lib/utils/csrf-client';

const fetchMock = vi.mocked(csrfFetch);
const USERS = ['CN=User 1,DC=example,DC=com', 'CN=User 2,DC=example,DC=com'];
// Raw single-group API shape, as a link opens it.
const group = toGroupRow({
  dn: 'CN=Staff,DC=example,DC=com',
  cn: 'Staff',
  groupType: -2147483646,
  member: USERS,
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/users/resolve')) {
      return Response.json({ items: USERS.map((dn, i) => ({ dn, displayName: `User ${i + 1}` })) });
    }
    if (init?.method === 'DELETE' && url.includes('User%202')) return Response.json({}, { status: 400 });
    return Response.json({});
  });
});

afterEach(cleanup);

const writes = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/api/groups/'));

async function openMembers(onSave = vi.fn()) {
  render(<GroupEditModal isOpen onClose={() => {}} group={group} onSave={onSave} initialTab="members" />);
  await screen.findByText('User 2');
  return onSave;
}

describe('group editor writes', () => {
  it('maps a linked group to its name, type and members', () => {
    expect(group).toMatchObject({ name: 'Staff', groupType: 'Security', groupScope: 'Global', members: USERS });
  });

  it('writes nothing when trash or undo is clicked, and stages a second removal', async () => {
    await openMembers();
    fireEvent.click(screen.getAllByTitle('Remove member')[0]);
    fireEvent.click(screen.getByTitle('Remove member'));
    expect(screen.getAllByText('Will be removed on save')).toHaveLength(2);
    fireEvent.click(screen.getAllByTitle('Undo removal')[0]);
    await new Promise((r) => setTimeout(r, 0));
    expect(writes()).toEqual([]);
  });

  it('reports the members that failed instead of plain success', async () => {
    const onSave = await openMembers();
    fireEvent.click(screen.getAllByTitle('Remove member')[0]);
    fireEvent.click(screen.getByTitle('Remove member'));
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].members).toEqual([USERS[1]]);
    expect(onSave.mock.calls[0][1]).toEqual(['Member could not be removed']);
  });

  it('does not let name, type or scope of an existing group be edited', () => {
    render(<GroupEditModal isOpen onClose={() => {}} group={group} onSave={vi.fn()} />);
    expect(screen.getByRole('textbox', { name: /group name/i })).toHaveProperty('readOnly', true);
    expect(screen.getByRole('combobox', { name: /group type/i })).toHaveProperty('disabled', true);
    expect(screen.getByRole('combobox', { name: /group scope/i })).toHaveProperty('disabled', true);
  });
});
