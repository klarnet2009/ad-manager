import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import ComputerEditModal from '@/app/dashboard/computers/ComputerEditModal';
import { computerChanges, toComputerRow } from '@/app/dashboard/computers/computer-row';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

afterEach(cleanup);

const computer = toComputerRow({ dn: 'CN=PC01,DC=example,DC=com', cn: 'PC01', location: 'Room 1' });

describe('computer editor', () => {
  it('sends only edited fields, with an empty string to clear', () => {
    expect(computerChanges(computer, { ...computer, location: '' })).toEqual({ location: '' });
  });

  it('stays open and shows the error when the save fails', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn().mockRejectedValue(new Error('Access denied'));
    render(<ComputerEditModal isOpen onClose={onClose} computer={computer} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Access denied'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
