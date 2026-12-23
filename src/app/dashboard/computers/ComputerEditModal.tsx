'use client';

import { useState, useEffect } from 'react';
import { UsersRound } from 'lucide-react';
import { Button, Input, Tabs, Textarea, type TabItem } from '@/components/ui';
import Modal from '../../../components/ui/Modal';

import type { Computer } from './computer-row';
import { formatDateTime } from '@/lib/utils/ad-time';
import { extractCN } from '@/lib/utils/dn-helpers';

interface ComputerEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  computer: Computer | null;
  onSave: (computer: Computer) => Promise<void> | void;
  readOnly?: boolean;
}

type Tab = 'general' | 'operating-system' | 'location' | 'member-of';

const TABS: TabItem[] = [
  { value: 'general', label: 'General' },
  { value: 'operating-system', label: 'Operating system' },
  { value: 'location', label: 'Location' },
  { value: 'member-of', label: 'Member of' },
];

export default function ComputerEditModal({ isOpen, onClose, computer, onSave, readOnly = false }: ComputerEditModalProps) {
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const [formData, setFormData] = useState<Computer>({
    id: '',
    name: '',
    dnsHostName: '',
    operatingSystem: '',
    operatingSystemVersion: '',
    description: '',
    location: '',
    managedBy: '',
    enabled: true,
    lastLogon: '',
    whenCreated: '',
    whenChanged: '',
    distinguishedName: '',
    memberOf: [],
  });
  const [isSaving, setIsSaving] = useState(false);
  // Surface save errors inline instead of swallowing them silently.
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !computer) return;
    setActiveTab('general');
    setFormData(computer);
    setSaveError(null);
  }, [computer, isOpen]);

  const handleChange = (field: keyof Computer, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      await onSave(formData);
      onClose();
    } catch (err) {
      // Keep the modal open and show the error inline (don't swallow it).
      setSaveError(err instanceof Error ? err.message : 'Unable to save changes. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  // Keyboard navigation for the tablist (WAI-ARIA tabs pattern).
  // Activation follows focus — arrow keys move focus and activate the tab.
  const renderTabContent = () => {
    switch (activeTab) {
      case 'general':
        return (
          <div className="space-y-4 tab-panel-enter">
            <Input
              label="Computer name"
              value={formData.name}
              readOnly
              autoComplete="off"
              spellCheck={false}
            />
            <Input
              label="DNS host name"
              value={formData.dnsHostName || '—'}
              readOnly
              autoComplete="off"
              spellCheck={false}
            />
            <Textarea
              label="Description"
              value={formData.description}
              onChange={(e) => handleChange('description', e.target.value)}
              readOnly={readOnly}
              rows={3}
            />
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm tabular-nums sm:grid-cols-[auto_1fr]">
              <dt className="text-[var(--color-text-tertiary)]">Distinguished name</dt>
              <dd className="break-all font-mono text-xs">{formData.distinguishedName}</dd>
              <dt className="text-[var(--color-text-tertiary)]">Last logon</dt>
              <dd>{formData.lastLogon ? formatDateTime(formData.lastLogon) : 'Never'}</dd>
              <dt className="text-[var(--color-text-tertiary)]">Created</dt>
              <dd>{formatDateTime(formData.whenCreated)}</dd>
              <dt className="text-[var(--color-text-tertiary)]">Modified</dt>
              <dd>{formatDateTime(formData.whenChanged)}</dd>
            </dl>
          </div>
        );

      case 'operating-system':
        return (
          <div className="space-y-4 tab-panel-enter">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [grid-template-rows:subgrid]">
              <Input
                label="Operating system"
                value={formData.operatingSystem || '—'}
                readOnly
              />
              <Input
                label="OS version"
                value={formData.operatingSystemVersion || '—'}
                readOnly
              />
            </div>
            <p className="text-xs text-[var(--color-text-tertiary)]">
              The computer writes these values when it joins the domain. They cannot be edited.
            </p>
          </div>
        );

      case 'location':
        return (
          <div className="space-y-4 tab-panel-enter">
            <Input
              label="Location"
              value={formData.location}
              onChange={(e) => handleChange('location', e.target.value)}
              placeholder="Building A, floor 2"
              readOnly={readOnly}
            />
            <Input
              label="Managed by"
              value={formData.managedBy}
              onChange={(e) => handleChange('managedBy', e.target.value)}
              placeholder="Distinguished name of a user or group"
              readOnly={readOnly}
            />
          </div>
        );

      case 'member-of':
        // Memberships are read-only here.
        return (
          <div className="space-y-3 tab-panel-enter">
            <h4 className="text-sm font-semibold text-[var(--color-text-primary)]">Group memberships</h4>
            {formData.memberOf.length > 0 ? (
              <ul className="max-h-64 divide-y divide-[var(--color-border-primary)] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-primary)]">
                {formData.memberOf.map((group) => (
                  <li key={group} className="flex items-center gap-2 px-3 py-2">
                    <UsersRound className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                    <span className="truncate text-sm text-[var(--color-text-primary)]" title={group}>
                      {extractCN(group) || group}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--color-text-tertiary)]">No group memberships</p>
            )}
          </div>
        );
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`${readOnly ? 'Computer' : 'Edit computer'} — ${computer?.name ?? ''}`}
      size="lg"
      footer={
        <>
          {saveError && (
            <span className="me-auto text-sm text-[var(--color-badge-error-text)]" role="alert">
              {saveError}
            </span>
          )}
          <Button variant="outline" onClick={onClose}>
            {readOnly ? 'Close' : 'Cancel'}
          </Button>
          {!readOnly && (
            <Button onClick={handleSubmit} isLoading={isSaving}>
              Save changes
            </Button>
          )}
        </>
      }
    >
      <Tabs
        tabs={TABS}
        value={activeTab}
        onValueChange={(tab) => setActiveTab(tab as Tab)}
        aria-label="Computer editor sections"
      >
        {/* One minimum height, so the dialog does not jump between tabs. */}
        <div className="pt-5 sm:min-h-[min(24rem,50vh)]">{renderTabContent()}</div>
      </Tabs>
    </Modal>
  );
}
