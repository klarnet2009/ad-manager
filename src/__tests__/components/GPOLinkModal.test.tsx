import { beforeAll, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import GPOLinkModal from '@/components/policies/GPOLinkModal';

const SALES = 'OU=Sales,DC=example,DC=com';
const STAFF = 'OU=Staff,DC=example,DC=com';

vi.mock('@/lib/utils/csrf-client', () => ({
  csrfFetch: vi.fn(async () => Response.json({ items: [{ dn: SALES, name: 'Sales' }, { dn: STAFF, name: 'Staff' }] })),
}));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  });
  Element.prototype.scrollIntoView = vi.fn();
});

it('adds a new link last and enabled, whatever the existing link on another OU is', async () => {
  const onSave = vi.fn();
  const gpo = {
    id: '{1}',
    name: 'Policy',
    distinguishedName: 'CN={1},CN=Policies,CN=System,DC=example,DC=com',
    gpoLinks: [{ targetDN: SALES, enabled: false, enforced: true, order: 1 }],
  };
  render(<GPOLinkModal isOpen onClose={() => {}} gpo={gpo} onSave={onSave} />);
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveProperty('value', '1'));

  fireEvent.click(screen.getByText('Staff'));
  fireEvent.click(screen.getByRole('button', { name: 'Link GPO' }));

  await waitFor(() => expect(onSave).toHaveBeenCalledWith({ targetDN: STAFF, enabled: true, enforced: false, order: undefined }));
});
