'use client';

import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import {
  Button,
  DateTime,
  DropdownMenu,
  ErrorState,
  IconButton,
  Inspector,
  Skeleton,
  StatusBadge,
  Tier0Badge,
  useToast,
  type InspectorFact,
} from '@/components/ui';
import { containerPath, errorMessage, USER_TEXT_FIELDS, useDomainPasswordPolicy, useUpdateUser, useUpnSuffixes, useUser } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { accountEndText, passwordExpiry, passwordExpiryText } from '@/lib/utils/account-status';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import { initials } from '@/lib/utils/person-name';
import { isTierZeroUser } from '@/lib/utils/tier0';
import UserAccountSection from './UserAccountSection';
import UserActionItems from './UserActionItems';
import UserGroupsSection, { ADD_GROUP_ID } from './UserGroupsSection';
import UserProfileSection from './UserProfileSection';
import { refusalText, refusedField } from './useRefusedField';
import { useUserDraft, type DraftErrors } from './useUserDraft';
import type { UserAction, UserRights } from './useUserRights';

export interface UserInspectorProps {
  /** Logon name or DN from the address, or null when nothing is open. */
  id: string | null;
  /** The row of the list, shown until the account itself is read. */
  row?: UserRow;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  rights: UserRights;
  onAction: (action: UserAction, user: UserRow) => void;
  /** The action that runs now, for its button. */
  running?: { dn: string; action: UserAction } | null;
  /** What went wrong with an action on this account. */
  failure?: { dn: string; message: string } | null;
}

const FACTS = ['Password expires', 'Last logon', 'Account expires', 'OU'] as const;

/** The open account beside the list: read, change, and the actions on it. */
export default function UserInspector({ id, row, onClose, onPrevious, onNext, rights, onAction, running, failure }: UserInspectorProps) {
  const { addToast } = useToast();
  const detail = useUser(id);
  const user = detail.data ?? row;
  const isFresh = !!detail.data && !detail.isPlaceholderData;
  const canEdit = !!user && rights.canEdit(user);
  const readOnly = !canEdit || (detail.isError && !isFresh);
  // Until the account itself is read, the fields may hold old values. They look the same and take nothing yet.
  const isWaiting = !isFresh && !detail.isError;

  const policy = useDomainPasswordPolicy({ enabled: !!id });
  const suffixes = useUpnSuffixes({ enabled: canEdit });
  const edit = useUserDraft(isFresh ? user : undefined, suffixes.data);
  const update = useUpdateUser();
  const [isSaving, setIsSaving] = useState(false);
  /** What Save said, for this account only. `tried` shows the marks on the fields. */
  const [save, setSave] = useState<{ owner: string; tried?: boolean; error?: string; refused?: { field: (typeof USER_TEXT_FIELDS)[number]; value?: string; text: string } }>({ owner: '' });
  const owner = user?.samAccountName ?? '';
  const { tried, error: saveError, refused } = save.owner === owner ? save : { tried: false, error: undefined, refused: undefined };
  const errors: DraftErrors = {
    // Only for the value that the server refused.
    ...(refused && edit.changes[refused.field] === refused.value && { [refused.field]: refused.text }),
    ...(tried && edit.errors),
  };
  const focusMistake = () => requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-inspector] [aria-invalid="true"]')?.focus());

  const submit = async () => {
    if (!user) return;
    if (Object.keys(edit.errors).length > 0) {
      setSave({ owner, tried: true });
      focusMistake();
      return;
    }
    setIsSaving(true);
    try {
      const { warnings } = await update.mutateAsync({ dn: user.dn, changes: edit.changes });
      // Groups are not guessed, so the account is read again before its changes go.
      await detail.refetch({ cancelRefetch: false });
      edit.clear();
      setSave({ owner, error: warnings.length > 0 ? `Not everything was saved. ${warnings.join('. ')}` : undefined });
      if (warnings.length === 0) addToast('success', `${user.name} saved`);
    } catch (problem) {
      const field = USER_TEXT_FIELDS.find((name) => name === refusedField(problem) && edit.changes[name] !== undefined);
      if (field) {
        setSave({ owner, refused: { field, value: edit.changes[field], text: refusalText(problem as Error) } });
        focusMistake();
      } else {
        setSave({ owner, error: errorMessage(problem) });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const openGroups = () => {
    const field = document.getElementById(ADD_GROUP_ID);
    field?.closest('[data-section]')?.scrollIntoView({ block: 'start', behavior: 'instant' });
    field?.focus({ preventScroll: true });
  };

  if (!user) {
    const { error } = detail;
    return (
      <Inspector
        open={!!id}
        onClose={onClose}
        objectKey={id ?? undefined}
        title={id?.includes('=') ? rdnValue(id) : (id ?? '')}
        facts={error ? undefined : FACTS.map((label) => ({ label, value: null, isLoading: true }))}
      >
        {error ? (
          <ErrorState
            title={error.code === 'not_found' ? 'This user was not found' : 'This user could not be loaded'}
            message={error.code === 'not_found' ? 'The account may have been deleted, renamed or moved.' : error.message}
            onRetry={error.code === 'not_found' ? undefined : () => void detail.refetch()}
            variant="compact"
          />
        ) : (
          <div className="-mx-5 border-t border-[var(--color-border-primary)] px-5 pt-4">
            {[96, 120, 144, 200, 72, 184, 110, 88].map((width) => (
              <div key={width} className="flex h-8 items-center">
                <Skeleton width={64} height={10} className="me-18" />
                <Skeleton width={width} height={10} />
              </div>
            ))}
          </div>
        )}
      </Inspector>
    );
  }

  const state = user.accountState;
  const isTier0 = isTierZeroUser(user);
  const expiry = passwordExpiry(user, policy.data);
  const facts: InspectorFact[] = [
    {
      label: FACTS[0],
      value: expiry.kind === 'unknown' ? null : (
        <span className={expiry.kind === 'at' && expiry.expired ? 'text-[var(--color-tint-warning-text)]' : undefined}>
          {expiry.kind === 'at' && expiry.expired && 'Expired '}
          {passwordExpiryText(user, policy.data)}
        </span>
      ),
      isLoading: expiry.kind === 'unknown' && policy.isLoading,
      title: expiry.kind === 'unknown' && policy.isError ? 'The password policy could not be read' : undefined,
    },
    { label: FACTS[1], value: user.lastLogon ? <DateTime value={user.lastLogon} /> : 'None on record' },
    {
      label: FACTS[2],
      value: <span className={state === 'expired' ? 'text-[var(--color-tint-warning-text)]' : undefined}>{accountEndText(user.accountExpires)}</span>,
    },
    { label: FACTS[3], value: containerPath(parentDn(user.dn)), title: parentDn(user.dn) },
  ];

  /** `solves`: this action ends the state that the header shows, so it is the one to press. */
  const button = (action: UserAction, label: string, onClick = () => onAction(action, user), solves = false) =>
    rights.offers(action) && (
      <Button
        // One button that changes its word, so that it keeps the focus.
        key={action === 'enable' ? 'disable' : action}
        variant={solves ? 'primary' : 'outline'}
        size="sm"
        disabledReason={rights.reason(action, user)}
        isLoading={running?.dn === user.dn && running.action === action}
        onClick={onClick}
      >
        {label}
      </Button>
    );
  const hasActions = rights.offers('reset-password') || rights.offers('move');

  const groupCount = user.memberOf.length + edit.draft.addGroups.length - edit.draft.removeGroups.length;
  const readError = detail.isError && (
    <span className="flex items-center justify-between gap-3">
      <span>The account could not be read again: {detail.error.message}</span>
      <Button variant="outline" size="xs" onClick={() => void detail.refetch()}>
        Try again
      </Button>
    </span>
  );

  return (
    <Inspector
      open={!!id}
      onClose={onClose}
      objectKey={user.samAccountName}
      icon={initials(user.name)}
      title={user.name}
      badge={
        (state !== 'active' || isTier0) && (
          <>
            {state !== 'active' && <StatusBadge status={state} />}
            {isTier0 && <Tier0Badge size="sm" />}
          </>
        )
      }
      logonName={user.samAccountName}
      onPrevious={onPrevious}
      onNext={onNext}
      actions={
        hasActions && (
          <>
            {user.lockedAt && button('unlock', 'Unlock', undefined, state === 'locked')}
            {button('reset-password', 'Reset password')}
            {button(user.enabled ? 'disable' : 'enable', user.enabled ? 'Disable' : 'Enable')}
            {button('add-to-group', 'Add to group', openGroups)}
            <DropdownMenu
              align="end"
              aria-label="More actions"
              trigger={
                <IconButton variant="outline" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label="More actions" />
              }
            >
              <UserActionItems more user={user} rights={rights} onAction={onAction} />
            </DropdownMenu>
          </>
        )
      }
      facts={facts}
      sections={[
        {
          id: 'profile',
          label: 'Profile',
          content: (
            <div inert={isWaiting}>
              <UserProfileSection user={user} edit={edit} errors={errors} readOnly={readOnly} />
            </div>
          ),
        },
        {
          id: 'groups',
          label: 'Groups',
          count: groupCount,
          content: (
            <div inert={isWaiting}>
              <UserGroupsSection
                user={user}
                edit={edit}
                canChange={!readOnly && rights.can('canManageSecurityGroups')}
                note={rights.can('canEditUsers') ? rights.reason('add-to-group', user) && `${rights.reason('add-to-group', user)}.` : undefined}
              />
            </div>
          ),
        },
        {
          id: 'account',
          label: 'Account',
          content: (
            <div inert={isWaiting}>
              <UserAccountSection
                user={user}
                edit={edit}
                errors={errors}
                policy={policy.data}
                canChangeEnd={!readOnly && rights.can('canEnableDisableUsers')}
                canChangeFlags={!readOnly && rights.can('canManagePermissions')}
                note={canEdit && !rights.can('canManagePermissions') ? 'Only administrators can change these two.' : undefined}
              />
            </div>
          ),
        },
      ]}
      changes={edit.count}
      onSave={canEdit ? submit : undefined}
      onDiscard={() => {
        edit.clear();
        setSave({ owner });
      }}
      isSaving={isSaving}
      error={saveError || (failure?.dn === user.dn && failure.message) || readError || undefined}
    />
  );
}
