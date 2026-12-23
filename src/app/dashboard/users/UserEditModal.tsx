'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { KeyRound } from 'lucide-react';
import { Alert, Button, Modal, ConfirmModal, Tabs, type TabItem, useToast } from '@/components/ui';
import {
  UserIdentityTab,
  UserAccessTab,
  UserSecurityTab,
} from '@/components/users';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { userFormSchema } from '@/lib/utils/input-validator';
import { isTierZeroUser } from '@/lib/utils/tier0';
import { accountState } from '@/lib/utils/account-status';
import { generatePassword } from '@/lib/utils/password-generator';
import IssuedPassword from './IssuedPassword';
import { userChanges, type UserSavePayload } from './user-changes';

export interface User {
  id: string;
  samAccountName: string;
  userPrincipalName: string;
  displayName: string;
  givenName: string;
  sn: string;
  mail: string;
  proxyAddresses: string[];
  department: string;
  title: string;
  company: string;
  manager: string;
  telephoneNumber: string;
  mobile: string;
  streetAddress: string;
  l: string;
  st: string;
  postalCode: string;
  co: string;
  memberOf: string[];
  enabled: boolean;
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  lastLogon: string;
  whenCreated: string;
  pwdLastSet?: string;
  accountExpires?: string;
  userAccountControl?: number;
}

export type TabType = 'general' | 'memberOf' | 'account';

export interface UserEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  /** Edits receive only the changed fields. Returns the server's warnings, if any. */
  onSave: (user: UserSavePayload, password?: string) => Promise<string[] | void> | string[] | void;
  onCloneGroups?: () => void;
  onResetPassword?: () => void;
  isNew?: boolean;
  initialTab?: TabType;
  readOnly?: boolean;
  canEditGroups?: boolean;
  canEditFlags?: boolean;
  canToggleEnabled?: boolean;
}

const initialUser: User = {
  id: '',
  samAccountName: '',
  userPrincipalName: '',
  displayName: '',
  givenName: '',
  sn: '',
  mail: '',
  proxyAddresses: [],
  department: '',
  title: '',
  company: '',
  manager: '',
  telephoneNumber: '',
  mobile: '',
  streetAddress: '',
  l: '',
  st: '',
  postalCode: '',
  co: '',
  memberOf: [],
  enabled: true,
  lastLogon: '',
  whenCreated: '',
  passwordNeverExpires: false,
  mustChangePassword: true,
};

export default function UserEditModal({
  isOpen,
  onClose,
  user,
  onSave,
  onCloneGroups,
  onResetPassword,
  isNew = false,
  initialTab = 'general',
  readOnly = false,
  canEditGroups = true,
  canEditFlags = true,
  canToggleEnabled = true,
}: UserEditModalProps) {
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [formData, setFormData] = useState<User>(initialUser);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [generated, setGenerated] = useState('');
  // Set after creating an account with a generated password: it is shown until dismissed.
  const [issued, setIssued] = useState<{ account: string; password: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Unsaved changes detection
  const [originalData, setOriginalData] = useState<User | null>(null);
  // What to do once the person agrees to discard their edits; null while nothing is asked.
  const [discardThen, setDiscardThen] = useState<(() => void) | null>(null);

  // Pending group changes
  const [pendingGroupAdds, setPendingGroupAdds] = useState<string[]>([]);
  const [pendingGroupRemoves, setPendingGroupRemoves] = useState<string[]>([]);

  // UPN state
  const [upnPrefix, setUpnPrefix] = useState('');
  const [upnSuffix, setUpnSuffix] = useState('');
  const [upnDirty, setUpnDirty] = useState(false);
  const [availableSuffixes, setAvailableSuffixes] = useState<string[]>([]);

  useEffect(() => {
    const clearPasswords = () => {
      setPassword('');
      setConfirmPassword('');
      setGenerated('');
      setIssued(null);
    };
    if (!isOpen) {
      // The dialog stays mounted: do not leave a password in the page once it has faded out.
      const timer = setTimeout(clearPasswords, 300);
      return () => clearTimeout(timer);
    }
    clearPasswords();
    setActiveTab(initialTab);
  }, [isOpen, user?.id, initialTab]);

  // The dialog stays mounted, so autoFocus cannot do this.
  useEffect(() => {
    if (isOpen && isNew) bodyRef.current?.querySelector('input')?.focus();
  }, [isOpen, isNew]);

  // Fetch available UPN domain suffixes
  useEffect(() => {
    const fetchSuffixes = async () => {
      try {
        const res = await csrfFetch('/api/domains/suffixes');
        if (res.ok) {
          const data = await res.json();
          const list: string[] = Array.isArray(data) ? data : data.suffixes || [];
          setAvailableSuffixes(list);
          if (list.length > 0 && !upnSuffix) {
            setUpnSuffix(list[0]);
          }
        }
      } catch (e) {
        console.error('Failed to fetch UPN suffixes:', e);
      }
    };
    if (isOpen) {
      fetchSuffixes();
    }
  }, [isOpen, upnSuffix]);

  const resetForm = useCallback(() => {
    const start = user ?? initialUser;
    setFormData(start);
    setOriginalData(start);
    setPendingGroupAdds([]);
    setPendingGroupRemoves([]);

    const fullUpn = start.userPrincipalName || '';
    const atIdx = fullUpn.indexOf('@');
    if (atIdx > 0) {
      setUpnPrefix(fullUpn.slice(0, atIdx));
      setUpnSuffix(fullUpn.slice(atIdx + 1));
    } else {
      setUpnPrefix(start.samAccountName || '');
    }
    setUpnDirty(false);
    setFieldErrors({});
  }, [user]);

  // Reset on every opening, so discarded edits do not come back
  useEffect(() => {
    if (isOpen) resetForm();
  }, [isOpen, resetForm]);

  // Auto-sync UPN prefix with sAMAccountName for new users if not manually edited
  useEffect(() => {
    if (isNew && !upnDirty) {
      setUpnPrefix(formData.samAccountName);
    }
  }, [formData.samAccountName, isNew, upnDirty]);

  // Group handlers
  const handleAddGroup = useCallback((groupDn: string) => {
    if (!groupDn) return;
    if (pendingGroupRemoves.includes(groupDn)) {
      setPendingGroupRemoves((prev) => prev.filter((g) => g !== groupDn));
      return;
    }
    if (!(formData.memberOf || []).includes(groupDn)) {
      setPendingGroupAdds((prev) => (prev.includes(groupDn) ? prev : [...prev, groupDn]));
    }
  }, [formData.memberOf, pendingGroupRemoves]);

  const handlePendingRemoveGroup = useCallback((groupDn: string) => {
    if (pendingGroupAdds.includes(groupDn)) {
      setPendingGroupAdds((prev) => prev.filter((g) => g !== groupDn));
    } else {
      setPendingGroupRemoves((prev) => [...prev, groupDn]);
    }
  }, [pendingGroupAdds]);

  const handleUndoRemoveGroup = useCallback((groupDn: string) => {
    setPendingGroupRemoves((prev) => prev.filter((g) => g !== groupDn));
  }, []);

  const handleChange = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleProxyAddressesChange = (addresses: string[], newPrimary?: string) => {
    setFormData((prev) => ({
      ...prev,
      proxyAddresses: addresses,
      ...(newPrimary !== undefined ? { mail: newPrimary } : {}),
    }));
  };

  const collectChanges = (): UserSavePayload => {
    if (!originalData) return {};
    const changes = userChanges(originalData, formData);
    const upn = upnPrefix ? `${upnPrefix}@${upnSuffix}` : '';
    if (upnDirty && upn !== (originalData.userPrincipalName || '')) changes.userPrincipalName = upn;
    if (pendingGroupAdds.length > 0) changes.addGroups = pendingGroupAdds;
    if (pendingGroupRemoves.length > 0) changes.removeGroups = pendingGroupRemoves;
    return changes;
  };

  const hasUnsavedChanges = (): boolean =>
    !readOnly &&
    (Object.keys(collectChanges()).length > 0 ||
      (isNew && (Boolean(password) || Boolean(formData.samAccountName))));

  /** Runs `next` at once, or after the person agrees to lose their edits. */
  const leave = (next: () => void) => {
    if (!issued && hasUnsavedChanges()) setDiscardThen(() => next);
    else next();
  };

  const handleClose = () => {
    if (!isSaving) leave(onClose);
  };

  const handleGeneratePassword = () => {
    const next = generatePassword(16);
    setGenerated(next);
    setPassword(next);
    setConfirmPassword(next);
    setFieldErrors((prev) => ({ ...prev, password: undefined, confirmPassword: undefined }));
  };

  // Create sends an explicit, allow-listed object. Never spread formData.
  const buildNewUser = (userPrincipalName: string): UserSavePayload => {
    const trim = (v: string | undefined) => (v || '').trim();

    return {
      samAccountName: trim(formData.samAccountName),
      userPrincipalName,
      displayName: trim(formData.displayName),
      givenName: trim(formData.givenName),
      sn: trim(formData.sn),
      mail: trim(formData.mail),
      proxyAddresses: formData.proxyAddresses || [],
      department: trim(formData.department),
      title: trim(formData.title),
      company: trim(formData.company),
      manager: trim(formData.manager),
      telephoneNumber: trim(formData.telephoneNumber),
      mobile: trim(formData.mobile),
      streetAddress: trim(formData.streetAddress),
      l: trim(formData.l),
      st: trim(formData.st),
      postalCode: trim(formData.postalCode),
      co: trim(formData.co),
      memberOf: pendingGroupAdds,
      enabled: formData.enabled ?? true,
      passwordNeverExpires: formData.passwordNeverExpires ?? false,
      mustChangePassword: formData.mustChangePassword ?? false,
    };
  };

  const validateForm = (): boolean => {
    const dataToValidate = {
      ...formData,
      password: isNew ? password : '',
      confirmPassword: isNew ? confirmPassword : '',
      upnPrefix,
      upnSuffix,
    };

    const issues: { path: PropertyKey[]; message: string }[] =
      userFormSchema.safeParse(dataToValidate).error?.issues ?? [];
    if (isNew && !password) {
      issues.push({ path: ['password'], message: 'Enter or generate a password' });
    }
    if (issues.length > 0) {
      const errors: Record<string, string> = {};
      let firstInvalidTab: TabType | null = null;

      for (const issue of issues) {
        const fieldName = issue.path[0] as string;
        if (fieldName && !errors[fieldName]) {
          errors[fieldName] = issue.message;

          if (!firstInvalidTab) {
            if (['password', 'confirmPassword'].includes(fieldName)) {
              firstInvalidTab = isNew ? 'general' : 'account';
            } else if (['mustChangePassword', 'passwordNeverExpires'].includes(fieldName)) {
              firstInvalidTab = 'account';
            } else if (fieldName === 'memberOf') {
              firstInvalidTab = 'memberOf';
            } else {
              firstInvalidTab = 'general';
            }
          }
        }
      }

      setFieldErrors(errors);
      if (firstInvalidTab) {
        setActiveTab(firstInvalidTab);
      }
      // After the render that marks the fields.
      setTimeout(() => bodyRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return false;
    }

    setFieldErrors({});
    return true;
  };

  const handleSubmit = async () => {
    if (readOnly || isSaving || issued || !validateForm()) return;

    const changes = isNew ? null : collectChanges();
    if (changes && Object.keys(changes).length === 0) {
      onClose();
      return;
    }

    setIsSaving(true);
    try {
      const warnings = changes
        ? await onSave(changes)
        : await onSave(buildNewUser(upnPrefix ? `${upnPrefix}@${upnSuffix}` : ''), password);
      const isIssued = isNew && password === generated;
      if (warnings && warnings.length > 0) {
        addToast('warning', `User saved, but: ${warnings.join('; ')}`, { isPersistent: true });
      } else if (!isIssued) {
        addToast('success', isNew ? `${formData.displayName} created` : `${formData.displayName} saved`);
      }
      setPendingGroupAdds([]);
      setPendingGroupRemoves([]);
      setUpnDirty(false);
      if (isIssued) {
        setIssued({ account: formData.samAccountName.trim(), password });
        return;
      }
      onClose();
    } catch (e) {
      console.error(e);
    } finally {
      setIsSaving(false);
    }
  };

  // Keyboard shortcut: Ctrl+Enter / Cmd+Enter to Save
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  // Compute error indicators per tab
  const generalFields = [
    'samAccountName',
    'displayName',
    'givenName',
    'sn',
    'userPrincipalName',
    'upnPrefix',
    'title',
    'department',
    'company',
    'manager',
    'mail',
    'proxyAddresses',
    'telephoneNumber',
    'mobile',
    'streetAddress',
    'l',
    'st',
    'postalCode',
    'co',
    ...(isNew ? ['password', 'confirmPassword'] : []),
  ];
  const memberOfFields = ['memberOf'];
  const accountFields = ['mustChangePassword', 'passwordNeverExpires'];

  const hasGeneralError = generalFields.some((f) => Boolean(fieldErrors[f]));
  const hasMemberOfError = memberOfFields.some((f) => Boolean(fieldErrors[f]));
  const hasAccountError = accountFields.some((f) => Boolean(fieldErrors[f]));

  const effectiveGroupCount =
    (formData.memberOf?.length || 0) + pendingGroupAdds.length - pendingGroupRemoves.length;

  const tabItems: TabItem[] = [
    {
      value: 'general',
      label: 'General',
      hasError: hasGeneralError,
    },
    {
      value: 'memberOf',
      label: 'Member of',
      badge: (
        <span className="rounded-full bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-xs tabular-nums text-[var(--color-text-secondary)]">
          {effectiveGroupCount}
        </span>
      ),
      hasError: hasMemberOfError,
    },
    {
      value: 'account',
      label: 'Account',
      hasError: hasAccountError,
    },
  ];

  const state = user ? accountState(user) : 'active';
  const description =
    user && !isNew
      ? `${user.samAccountName}${state === 'active' ? '' : state === 'disabled' ? ' · Account disabled' : ' · Account expired'}`
      : undefined;
  const title = isNew
    ? issued
      ? 'User created'
      : 'New user'
    : `${readOnly ? 'User' : 'Edit user'} — ${user?.displayName || user?.samAccountName || ''}`;

  return (
    <>
      <ConfirmModal
        isOpen={discardThen !== null}
        onClose={() => setDiscardThen(null)}
        onConfirm={() => {
          setDiscardThen(null);
          resetForm();
          discardThen?.();
        }}
        title="Discard unsaved changes?"
        message={
          isNew
            ? 'This user has not been created yet. What you entered will be lost.'
            : `Your changes to ${user?.displayName || user?.samAccountName} have not been saved and will be lost.`
        }
        confirmText="Discard changes"
        cancelText="Continue editing"
        variant="danger"
      />

      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        closeOnOverlayClick={!issued}
        closeOnEscape={!issued}
        title={title}
        description={description}
        size={issued ? 'md' : 'lg'}
        footer={
          issued ? (
            <Button variant="outline" onClick={onClose}>
              Done
            </Button>
          ) : (
            <div className="flex w-full items-center gap-2">
              {!isNew && onResetPassword && (
                <Button
                  variant="outline"
                  onClick={() => leave(onResetPassword)}
                  disabled={isSaving}
                  aria-label="Reset password"
                  title="Reset password"
                  leftIcon={<KeyRound className="h-4 w-4" />}
                  className="max-sm:gap-0 max-sm:px-3"
                >
                  <span className="max-sm:hidden">Reset password</span>
                </Button>
              )}
              <div className="ms-auto flex items-center gap-2">
                <Button variant="outline" onClick={handleClose} disabled={isSaving}>
                  {readOnly ? 'Close' : 'Cancel'}
                </Button>
                {!readOnly && (
                  <Button
                    onClick={handleSubmit}
                    isLoading={isSaving}
                    title="Ctrl+Enter"
                    aria-keyshortcuts="Control+Enter"
                  >
                    {isNew ? 'Create user' : 'Save changes'}
                  </Button>
                )}
              </div>
            </div>
          )
        }
      >
        {issued ? (
          <IssuedPassword account={issued.account} password={issued.password} />
        ) : (
          <div ref={bodyRef} className="space-y-4" onKeyDown={handleKeyDown}>
            {!isNew && user && isTierZeroUser(user) && (
              <Alert
                variant="warning"
                title="Tier-0 account"
                description="It belongs to a group that controls the domain. Changes to its password, flags or groups affect the security of the whole domain."
              />
            )}

            <Tabs
              tabs={tabItems}
              value={activeTab}
              onValueChange={(val) => setActiveTab(val as TabType)}
              aria-label="User properties"
            >
              {/* One minimum height, so the dialog does not jump between tabs. */}
              <div className="tab-panel-enter pt-5 sm:min-h-[min(32rem,56vh)]">
                {activeTab === 'general' && (
                  <UserIdentityTab
                    formData={formData}
                    handleChange={handleChange}
                    isNew={isNew}
                    upnPrefix={upnPrefix}
                    setUpnPrefix={setUpnPrefix}
                    upnSuffix={upnSuffix}
                    setUpnSuffix={setUpnSuffix}
                    setUpnDirty={setUpnDirty}
                    availableSuffixes={availableSuffixes}
                    proxyAddresses={formData.proxyAddresses || []}
                    onProxyAddressesChange={handleProxyAddressesChange}
                    disabled={readOnly}
                    errors={fieldErrors}
                    password={password}
                    setPassword={setPassword}
                    confirmPassword={confirmPassword}
                    setConfirmPassword={setConfirmPassword}
                    onGeneratePassword={handleGeneratePassword}
                    isGenerated={Boolean(generated) && password === generated}
                  />
                )}

                {activeTab === 'memberOf' && (
                  <UserAccessTab
                    memberOf={formData.memberOf || []}
                    pendingGroupAdds={pendingGroupAdds}
                    pendingGroupRemoves={pendingGroupRemoves}
                    onAddGroup={handleAddGroup}
                    onPendingRemoveGroup={handlePendingRemoveGroup}
                    onUndoRemoveGroup={handleUndoRemoveGroup}
                    onCloneGroups={onCloneGroups && (() => leave(onCloneGroups))}
                    isNew={isNew}
                    disabled={readOnly || !canEditGroups}
                  />
                )}

                {activeTab === 'account' && (
                  <UserSecurityTab
                    formData={formData}
                    handleChange={handleChange}
                    isNew={isNew}
                    disableEnabled={readOnly || (!isNew && !canToggleEnabled)}
                    disableFlags={readOnly || (!isNew && !canEditFlags)}
                  />
                )}
              </div>
            </Tabs>
          </div>
        )}
      </Modal>
    </>
  );
}
