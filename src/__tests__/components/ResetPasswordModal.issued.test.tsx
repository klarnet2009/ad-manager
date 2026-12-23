import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import ResetPasswordModal from '@/app/dashboard/users/ResetPasswordModal';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/utils/csrf-client', () => ({
  csrfFetch: vi.fn(async () => Response.json({ success: true })),
  parseErrorResponse: vi.fn(),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
});

describe('reset password', () => {
  it('keeps a generated password on screen until Done', async () => {
    const onClose = vi.fn();
    render(<ResetPasswordModal isOpen onClose={onClose} user={{ samAccountName: 'jane', displayName: 'Jane Roe' }} />);
    expect(document.activeElement).toBe(screen.getByLabelText(/^new password/i));
    fireEvent.click(screen.getByRole('button', { name: /generate strong password/i }));
    const value = (screen.getByLabelText(/^new password/i) as HTMLInputElement).value;
    const submit = screen.getByRole('button', { name: /reset password$/i });
    await waitFor(() => expect(submit).toHaveProperty('disabled', false));
    fireEvent.click(submit);

    await screen.findByText(value);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /done/i }));
    expect(onClose).toHaveBeenCalled();
  });
});
