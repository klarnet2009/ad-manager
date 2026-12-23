'use client';

import { useState, useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Users, UserPlus, Trash2, Loader2, User, Monitor } from 'lucide-react';

import { Alert, Button, Input, Select, Tabs, Textarea, type TabItem } from '@/components/ui';
import Modal, { ConfirmModal } from '@/components/ui/Modal';
import AddMemberModal from './AddMemberModal';
import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';
import { groupFormSchema, type GroupFormData } from '@/lib/utils/input-validator';
import { extractCN } from '@/lib/utils/dn-helpers';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import { formatDateTime } from '@/lib/utils/ad-time';
import type { Group } from './group-row';

interface GroupEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: Group | null;
  onSave: (group: Group, warnings: string[]) => void;
  isNew?: boolean;
  initialTab?: Tab;
  readOnly?: boolean;
  canManageMembers?: boolean;
}

type Tab = 'general' | 'members' | 'managedBy';

const TABS: TabItem[] = [
  { value: 'general', label: 'General' },
  { value: 'members', label: 'Members' },
  { value: 'managedBy', label: 'Managed by' },
];

export default function GroupEditModal({ isOpen, onClose, group, onSave, isNew = false, initialTab = 'general', readOnly = false, canManageMembers = true }: GroupEditModalProps) {
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  const [isSaving, setIsSaving] = useState(false);
  const [memberDetails, setMemberDetails] = useState<any[]>([]);
  const memberDetailsRef = useRef<any[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [isAddMemberModalOpen, setIsAddMemberModalOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showUnsavedConfirm, setShowUnsavedConfirm] = useState(false);

  // Pending member additions/removals flow states
  const [pendingMemberAdds, setPendingMemberAdds] = useState<string[]>([]);
  const [pendingMemberRemoves, setPendingMemberRemoves] = useState<string[]>([]);
  const [currentMembers, setCurrentMembers] = useState<string[]>([]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<GroupFormData>({

    resolver: zodResolver(groupFormSchema),
    defaultValues: {
      name: '',
      cn: '',
      description: '',
      groupType: 'Security',
      groupScope: 'Global',
      mail: '',
      managedBy: '',
      notes: '',
    },
  });

  const formValues = watch();

  useEffect(() => {
    memberDetailsRef.current = memberDetails;
  }, [memberDetails]);

  useEffect(() => {
    if (!isOpen) {
      setActiveTab(initialTab);
      setMemberDetails([]);
      setPendingMemberAdds([]);
      setPendingMemberRemoves([]);
      setShowUnsavedConfirm(false);
      setSaveError(null);
    }
  }, [isOpen, initialTab]);


  const lastGroupIdRef = useRef<string | null>(null);

  useEffect(() => {
    const currentId = group?.id || null;
    if (currentId !== lastGroupIdRef.current) {
      setMemberDetails([]);
      setPendingMemberAdds([]);
      setPendingMemberRemoves([]);
      lastGroupIdRef.current = currentId;
    }
  }, [group]);

  // Reset on every opening, so discarded input does not come back
  useEffect(() => {
    if (!isOpen) return;
    if (group) {
      reset({
        name: group.name || '',
        cn: group.cn || group.name || '',
        description: group.description || '',
        groupType: group.groupType || 'Security',
        groupScope: group.groupScope || 'Global',
        mail: group.mail || '',
        managedBy: group.managedBy || '',
        notes: group.notes || '',
      });
      setCurrentMembers(group.members || []);
      setPendingMemberAdds([]);
      setPendingMemberRemoves([]);
    } else if (isNew) {
      reset({
        name: '',
        cn: '',
        description: '',
        groupType: 'Security',
        groupScope: 'Global',
        mail: '',
        managedBy: '',
        notes: '',
      });
      setCurrentMembers([]);
      setPendingMemberAdds([]);
      setPendingMemberRemoves([]);
    }
  }, [group, isNew, reset, isOpen]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    // Set when the members change or another group opens, so that a late answer cannot overwrite them.
    let cancelled = false;
    const fetchMemberDetails = async () => {
      if (!isOpen) return;
      const allDisplayDns = [...currentMembers, ...pendingMemberAdds];
      if (activeTab === 'members' && allDisplayDns.length > 0) {
        const cachedDetails = memberDetailsRef.current;
        const existingDns = new Set(cachedDetails.map(m => m.dn?.toLowerCase()).filter(Boolean));
        const newDns = allDisplayDns.filter(dn => !existingDns.has(dn?.toLowerCase()));

        if (newDns.length === 0) {
          const existingMap = new Map(cachedDetails.map(m => [m.dn?.toLowerCase(), m]));
          const filteredAndOrdered = allDisplayDns
            .map(dn => existingMap.get(dn?.toLowerCase()))
            .filter((m): m is any => !!m);
          setMemberDetails(filteredAndOrdered);
          return;
        }

        setLoadingMembers(true);
        const newDetailsMap = new Map<string, any>();
        try {
          // The route accepts at most 200 DNs per request.
          for (let i = 0; i < newDns.length; i += 200) {
            const response = await csrfFetch('/api/users/resolve', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ dns: newDns.slice(i, i + 200) })
            });
            if (cancelled) return;
            if (!response.ok) continue;
            const data = await response.json();
            if (cancelled) return;
            for (const u of data.items) newDetailsMap.set(u.dn?.toLowerCase(), u);
          }
        } catch (error) {
          console.error('Failed to resolve members:', error);
        }
        if (cancelled) return;

        const existingMap = new Map<string, any>(cachedDetails.map(m => [m.dn?.toLowerCase(), m]));
        const enrichedMembers = allDisplayDns.map(dn => {
          const dnKey = dn?.toLowerCase();
          const cached = existingMap.get(dnKey);
          if (cached) {
            return cached;
          }

          const newDetails = newDetailsMap.get(dnKey);
          return {
            dn,
            displayName: newDetails?.displayName || newDetails?.name || extractCN(dn) || dn,
            username: newDetails?.samAccountName || newDetails?.sAMAccountName || '',
            mail: newDetails?.mail,
            type: newDetails?.type || 'user'
          };
        });
        setMemberDetails(enrichedMembers);
        setLoadingMembers(false);
      } else if (allDisplayDns.length === 0) {
        setMemberDetails([]);
      }
    };

    fetchMemberDetails();
    return () => {
      cancelled = true;
      setLoadingMembers(false);
    };
  }, [isOpen, activeTab, currentMembers, pendingMemberAdds]);


  const onFormSubmit = async (data: GroupFormData) => {
    if (readOnly) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const combinedGroupType = (() => {
        const t = data.groupType;
        const s = data.groupScope;
        if (t === 'Security') {
          return s === 'DomainLocal' ? -2147483644 : s === 'Universal' ? -2147483640 : -2147483646;
        }
        return s === 'DomainLocal' ? 4 : s === 'Universal' ? 8 : 2;
      })();
      const numericScope = data.groupScope === 'DomainLocal' ? 4 : data.groupScope === 'Universal' ? 8 : 2;

      let groupDn = group?.id || '';
      const warnings: string[] = [];
      let attributesSaved = false;

      if (isNew) {
        const samAccountName = (data.name || data.cn || '').trim();
        const res = await csrfFetch('/api/groups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            samAccountName,
            cn: data.cn || data.name,
            description: data.description || undefined,
            managedBy: data.managedBy || undefined,
            groupType: combinedGroupType,
            groupScope: numericScope,
          }),
        });
        if (!res.ok) {
          throw new Error(await parseErrorResponse(res, 'Unable to create group. Try again.'));
        }
        const created = await res.json().catch(() => null);
        groupDn = created?.dn || created?.distinguishedName || groupDn;
        warnings.push(...(created?.warnings ?? []));
        attributesSaved = true;
      } else {
        const attrChanges: Record<string, string> = {};
        if (group && data.description !== group.description) {
          attrChanges.description = data.description || '';
        }
        if (group && data.managedBy !== group.managedBy) {
          attrChanges.managedBy = data.managedBy || '';
        }
        if (Object.keys(attrChanges).length > 0) {
          const putRes = await csrfFetch(`/api/groups/${encodeURIComponent(groupDn)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(attrChanges),
          });
          if (!putRes.ok) {
            throw new Error(await parseErrorResponse(putRes, 'Unable to update group. Try again.'));
          }
          const updated = await putRes.json().catch(() => null);
          warnings.push(...(updated?.warnings ?? []));
          attributesSaved = true;
        }
      }

      const failedAdds: string[] = [];
      const failedRemoves: string[] = [];
      for (const memberDn of pendingMemberAdds) {
        const r = await csrfFetch(`/api/groups/${encodeURIComponent(groupDn)}/members`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ memberDn }),
        });
        if (!r.ok) {
          failedAdds.push(memberDn);
          warnings.push(await parseErrorResponse(r, `Failed to add member ${extractCN(memberDn)}`));
        }
      }
      for (const memberDn of pendingMemberRemoves) {
        const r = await csrfFetch(
          `/api/groups/${encodeURIComponent(groupDn)}/members?memberDn=${encodeURIComponent(memberDn)}`,
          { method: 'DELETE' }
        );
        if (!r.ok) {
          failedRemoves.push(memberDn);
          warnings.push(await parseErrorResponse(r, `Failed to remove member ${extractCN(memberDn)}`));
        }
      }

      const memberOps = pendingMemberAdds.length + pendingMemberRemoves.length;
      if (!attributesSaved && memberOps > 0 && failedAdds.length + failedRemoves.length === memberOps) {
        // Nothing was written, so keep the dialog and the staged changes.
        throw new Error(warnings.join('; '));
      }
      if (!attributesSaved && memberOps === 0) {
        onClose();
        return;
      }

      const removedDns = pendingMemberRemoves
        .filter((dn) => !failedRemoves.includes(dn))
        .map((dn) => dn.toLowerCase());
      const finalMembers = currentMembers
        .filter((dn) => !removedDns.includes(dn.toLowerCase()))
        .concat(pendingMemberAdds.filter((dn) => !failedAdds.includes(dn)));
      await onSave({
        id: groupDn,
        cn: data.cn || data.name,
        name: data.name,
        samAccountName: group?.samAccountName || data.name,
        description: data.description || '',
        groupType: data.groupType,
        groupScope: data.groupScope,
        mail: data.mail || '',
        managedBy: data.managedBy || '',
        members: finalMembers,
        memberOf: group?.memberOf || [],
        notes: data.notes || '',
        whenCreated: group?.whenCreated || '',
        whenChanged: group?.whenChanged || '',
      }, warnings);
      onClose();
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : 'Unable to save group. Try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddMembers = (newMembers: string[]) => {
    const uniqueNew = newMembers.filter(
      dn => !currentMembers.some(m => m.toLowerCase() === dn.toLowerCase()) &&
            !pendingMemberAdds.some(m => m.toLowerCase() === dn.toLowerCase())
    );

    const reAdded = newMembers.filter(dn =>
      pendingMemberRemoves.some(m => m.toLowerCase() === dn.toLowerCase())
    );
    if (reAdded.length > 0) {
      setPendingMemberRemoves(prev => prev.filter(dn =>
        !reAdded.some(r => r.toLowerCase() === dn.toLowerCase())
      ));
    }

    if (uniqueNew.length > 0) {
      setPendingMemberAdds(prev => [...prev, ...uniqueNew]);
    }
  };

  const handleRemoveMember = (dn: string, isPendingAdd: boolean) => {
    if (isPendingAdd) {
      setPendingMemberAdds(prev => prev.filter(m => m.toLowerCase() !== dn.toLowerCase()));
    } else {
      if (!pendingMemberRemoves.some(m => m.toLowerCase() === dn.toLowerCase())) {
        setPendingMemberRemoves(prev => [...prev, dn]);
      }
    }
  };

  const handleUndoRemoveMember = (dn: string) => {
    setPendingMemberRemoves(prev => prev.filter(m => m.toLowerCase() !== dn.toLowerCase()));
  };

  const hasUnsavedChanges = (): boolean => {
    if (pendingMemberAdds.length > 0 || pendingMemberRemoves.length > 0) return true;

    if (!group) {
      return isNew && (
        formValues.name !== '' ||
        (formValues.cn !== undefined && formValues.cn !== '') ||
        (formValues.description !== undefined && formValues.description !== '') ||
        (formValues.managedBy !== undefined && formValues.managedBy !== '')
      );
    }

    return (
      (formValues.name || '') !== (group.name || '') ||
      (formValues.description || '') !== (group.description || '') ||
      (formValues.managedBy || '') !== (group.managedBy || '') ||
      (formValues.groupType || 'Security') !== (group.groupType || 'Security') ||
      (formValues.groupScope || 'Global') !== (group.groupScope || 'Global')
    );

  };

  const handleClose = () => {
    if (hasUnsavedChanges()) {
      setShowUnsavedConfirm(true);
    } else {
      onClose();
    }
  };

  const handleForceClose = () => {
    setShowUnsavedConfirm(false);
    onClose();
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'general':
        return (
          <div className="space-y-4 tab-panel-enter">
            <Input
              label="Group name"
              required
              data-autofocus={isNew ? '' : undefined}
              error={errors.name?.message}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              readOnly={!isNew}
              helperText={isNew ? undefined : 'Name, type and scope cannot be changed here.'}
              {...register('name')}
            />
            <Textarea
              label="Description"
              rows={3}
              error={errors.description?.message}
              readOnly={readOnly}
              {...register('description')}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [grid-template-rows:subgrid]">
              <Select
                label="Group type"
                error={errors.groupType?.message}
                {...(isNew ? register('groupType') : { value: group?.groupType, disabled: true, onChange: () => {} })}
              >
                <option value="Security">Security group</option>
                <option value="Distribution">Distribution group</option>
              </Select>
              <Select
                label="Group scope"
                error={errors.groupScope?.message}
                {...(isNew ? register('groupScope') : { value: group?.groupScope, disabled: true, onChange: () => {} })}
              >
                <option value="Global">Global</option>
                <option value="DomainLocal">Domain local</option>
                <option value="Universal">Universal</option>
              </Select>
            </div>
            {!isNew && group && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm tabular-nums">
                <dt className="text-[var(--color-text-tertiary)]">Created</dt>
                <dd>{formatDateTime(group.whenCreated)}</dd>
                <dt className="text-[var(--color-text-tertiary)]">Modified</dt>
                <dd>{formatDateTime(group.whenChanged)}</dd>
              </dl>
            )}
          </div>
        );

      case 'members': {
        const allDisplayDns = [...currentMembers, ...pendingMemberAdds];
        const totalCount = currentMembers.length - pendingMemberRemoves.length + pendingMemberAdds.length;
        const has = (list: string[], dn: string) => list.some(m => m.toLowerCase() === dn.toLowerCase());
        // Names that are not resolved yet are listed by DN.
        const rows: any[] = memberDetails.length > 0 ? memberDetails : allDisplayDns.map(dn => ({ dn, displayName: dn }));

        return (
          <div className="space-y-3 tab-panel-enter">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-[var(--color-text-primary)] tabular-nums">
                Group members ({totalCount})
              </h4>
              {canManageMembers && !readOnly && (
                <Button variant="outline" size="sm" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setIsAddMemberModalOpen(true)}>
                  Add members
                </Button>
              )}
            </div>

            {(pendingMemberAdds.length > 0 || pendingMemberRemoves.length > 0) && (
              <p className="text-sm text-[var(--color-tint-warning-text)] tabular-nums" role="status">
                Not saved yet: {[
                  pendingMemberAdds.length > 0 && `${pendingMemberAdds.length} to add`,
                  pendingMemberRemoves.length > 0 && `${pendingMemberRemoves.length} to remove`,
                ].filter(Boolean).join(', ')}.
              </p>
            )}

            {loadingMembers ? (
              <div className="flex justify-center py-8" role="status" aria-label="Loading members">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--color-tint-primary-text)]" />
              </div>
            ) : allDisplayDns.length > 0 ? (
              <ul className="max-h-[min(400px,45dvh)] divide-y divide-[var(--color-border-primary)] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-primary)]">
                {rows.map((member) => {
                  const isPendingAdd = has(pendingMemberAdds, member.dn);
                  const isPendingRemove = has(pendingMemberRemoves, member.dn);
                  const TypeIcon = member.type === 'computer' ? Monitor : member.type === 'group' ? Users : User;

                  return (
                    <li
                      key={member.dn}
                      className={`flex items-center gap-3 px-3 py-2 ${
                        isPendingAdd
                          ? 'bg-[var(--color-tint-success-bg)]'
                          : isPendingRemove
                            ? 'bg-[var(--color-tint-error-bg)]'
                            : ''
                      }`}
                    >
                      <TypeIcon className="h-4 w-4 shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-sm font-medium ${
                            isPendingRemove
                              ? 'text-[var(--color-tint-error-text)] line-through'
                              : 'text-[var(--color-text-primary)]'
                          }`}
                          title={member.dn}
                        >
                          {member.displayName}
                        </p>
                        {member.username && (
                          <p className="truncate font-mono text-xs text-[var(--color-text-secondary)]">{member.username}</p>
                        )}
                        {isPendingAdd && (
                          <p className="text-xs font-medium text-[var(--color-tint-success-text)]">
                            New - will be added on save
                          </p>
                        )}
                        {isPendingRemove && (
                          <p className="text-xs font-medium text-[var(--color-tint-error-text)]">
                            Will be removed on save
                          </p>
                        )}
                      </div>

                      {!canManageMembers || readOnly ? null : isPendingRemove ? (
                        <button
                          type="button"
                          onClick={() => handleUndoRemoveMember(member.dn)}
                          className="min-h-9 shrink-0 rounded-[var(--radius-md)] px-2 text-xs font-medium text-[var(--color-text-link)] hover:bg-[var(--color-bg-hover)] max-sm:min-h-11"
                          title="Undo removal"
                        >
                          Undo
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.dn, isPendingAdd)}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--color-text-tertiary)] transition-colors hover:bg-[var(--color-badge-error-bg)] hover:text-[var(--color-badge-error-text)] max-sm:h-11 max-sm:w-11"
                          title="Remove member"
                          aria-label={`Remove member ${member.displayName}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-6 text-center text-sm text-[var(--color-text-tertiary)]">No members in this group</p>
            )}

            <p className="text-xs text-[var(--color-text-tertiary)]">
              Changes apply when you choose {isNew ? 'Create group' : 'Save changes'}. People may need to sign out and
              in again before a new membership takes effect.
            </p>
          </div>
        );
      }

      case 'managedBy':
        return (
          <div className="space-y-4 tab-panel-enter">
            <Input
              label="Managed by"
              placeholder="Distinguished name of a user or group"
              error={errors.managedBy?.message}
              helperText="Records who is responsible for this group. This alone does not give permission to change members."
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              readOnly={readOnly}
              {...register('managedBy')}
            />
          </div>
        );
    }
  };

  return (
    <>
      <ConfirmModal
        isOpen={showUnsavedConfirm}
        onClose={() => setShowUnsavedConfirm(false)}
        onConfirm={handleForceClose}
        title="Discard changes?"
        message="Your changes to this group are not saved."
        confirmText="Discard changes"
        cancelText="Keep editing"
        variant="danger"
      />

      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        title={isNew ? 'New group' : `${readOnly ? 'Group' : 'Edit group'} — ${group?.name ?? ''}`}
        size="lg"
        footer={
          <>
            {saveError && (
              <span className="me-auto text-sm text-[var(--color-badge-error-text)]" role="alert">
                {saveError}
              </span>
            )}
            <Button variant="outline" onClick={handleClose}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly && (
              <Button type="submit" form="group-edit-form" isLoading={isSaving}>
                {isNew ? 'Create group' : 'Save changes'}
              </Button>
            )}
          </>
        }
      >
        {!isNew && group && isTierZeroGroup(group.name || group.cn) && (
          <Alert
            variant="warning"
            title="Tier-0 group"
            description="Its members control the domain or a domain controller. Changes to its membership affect the security of the whole domain."
            className="mb-4"
          />
        )}

        <form id="group-edit-form" onSubmit={handleSubmit(onFormSubmit)} noValidate>
          <Tabs
            tabs={TABS}
            value={activeTab}
            onValueChange={(tab) => setActiveTab(tab as Tab)}
            aria-label="Group editor sections"
          >
            {/* One minimum height, so the dialog does not jump between tabs. */}
            <div className="pt-5 sm:min-h-[min(24rem,50vh)]">{renderTabContent()}</div>
          </Tabs>
        </form>

        <AddMemberModal
          isOpen={isAddMemberModalOpen}
          onClose={() => setIsAddMemberModalOpen(false)}
          onAdd={handleAddMembers}
          existingMembers={[...currentMembers, ...pendingMemberAdds]}
        />
      </Modal>
    </>
  );
}
