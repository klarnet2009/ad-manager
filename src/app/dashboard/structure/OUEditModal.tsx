'use client';

import { Button } from '../../../components/ui';
import Modal from '../../../components/ui/Modal';

interface OrganizationalUnit {
  id: string;
  name: string;
  dn: string;
  description: string;
  managedBy: string;
  isProtected: boolean;
  gpoLinks: string[];
  whenCreated: string;
  whenChanged: string;
}

interface OUEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  ou: OrganizationalUnit | null;
  parentDn?: string;
  /**
   * Retained for API compatibility with the structure page. The modal is not
   * connected to the OU write endpoints, so it never invokes this.
   */
  onSave?: (ou: OrganizationalUnit) => void;
  /**
   * Retained for API compatibility. The create flow is hidden: the modal
   * renders a "no data" message instead of a new OU form.
   */
  isNew?: boolean;
  /**
   * Number of immediate child nodes (users + groups + computers + child OUs),
   * if known. The structure page passes the selected node's child count so the
   * modal can show it.
   */
  childCount?: number;
}

/**
 * Read-only "OU Details" modal.
 *
 * The modal is not connected to the OU read or write endpoints, so it shows
 * only what the tree node knows (name, DN and child count) and points the
 * operator at ADUC for everything else. No Save button.
 */
export default function OUEditModal({ isOpen, onClose, ou, isNew = false, childCount }: OUEditModalProps) {
  // Create is not supported. If isNew, fall through to the read-only hint
  // state: the caller should not open the modal in create mode, but guard
  // defensively.
  const titleName = ou?.name ?? '';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isNew || !ou ? 'OU properties' : `${titleName} properties`}
      size="md"
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-[var(--color-text-tertiary)]">Name</dt>
          <dd className="text-[var(--color-text-primary)]">{ou?.name || '—'}</dd>

          <dt className="text-[var(--color-text-tertiary)]">Distinguished name</dt>
          <dd className="break-all font-mono text-xs text-[var(--color-text-primary)]">
            {ou?.id || ou?.dn || '—'}
          </dd>

          {typeof childCount === 'number' && (
            <>
              <dt className="text-[var(--color-text-tertiary)]">Child OUs</dt>
              <dd className="tabular-nums text-[var(--color-text-primary)]">{childCount}</dd>
            </>
          )}
        </dl>

        <p role="status" className="text-xs text-[var(--color-text-tertiary)]">
          Description, manager, deletion protection, linked GPOs, permissions and dates are not shown here. View or
          change them in Active Directory Users and Computers (ADUC).
        </p>
      </div>
    </Modal>
  );
}
