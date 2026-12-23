'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { MoreHorizontal, Trash2 } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuItem,
  ErrorState,
  IconButton,
  Inspector,
  Skeleton,
  Tier0Badge,
  useToast,
  type InspectorFact,
} from '@/components/ui';
import { useConfirm } from '@/hooks';
import { containerPath, errorMessage, useDirectoryNames, useGroup, useUpdateGroup } from '@/lib/query';
import type { GroupRow } from '@/lib/types/dto';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import { isTierZeroGroup } from '@/lib/utils/tier0';
import GroupDetailsSection, { GroupParentsSection } from './GroupDetailsSection';
import GroupMembersSection, { ADD_MEMBER_ID } from './GroupMembersSection';
import { GroupIcon, SCOPE_LABELS, memberCountText } from './group-text';
import { useGroupDraft } from './useGroupDraft';
import type { GroupAction, GroupRights } from './useGroupRights';

export interface GroupInspectorProps {
  /** DN or name from the address, or null when nothing is open. */
  id: string | null;
  /** The row of the list, shown until the group itself is read. */
  row?: GroupRow;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  rights: GroupRights;
  onAction: (action: GroupAction, group: GroupRow) => void;
  /** The action that runs now, for its button. */
  running?: { dn: string; action: GroupAction } | null;
  /** DN of the group whose field for a new member takes the focus, as soon as it can be used. */
  addTo?: string | null;
  onAddReady?: () => void;
}

const FACTS = ['Type', 'Scope', 'Managed by', 'OU'] as const;

/** The open group beside the list: its members first, then what it is. */
export default function GroupInspector({ id, row, onClose, onPrevious, onNext, rights, onAction, running, addTo, onAddReady }: GroupInspectorProps) {
  const { addToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const detail = useGroup(id);
  const group = detail.data ?? row;
  const isFresh = !!detail.data && !detail.isPlaceholderData;
  const canEdit = !!group && rights.canEdit(group);
  const readOnly = !canEdit || (detail.isError && !isFresh);
  // A list row has only the first members and may be old. It looks the same and takes nothing yet.
  const isWaiting = !isFresh && !detail.isError;
  const canChangeMembers = !!group && !readOnly && rights.canChangeMembers(group);

  const edit = useGroupDraft(isFresh ? group : undefined);
  const update = useUpdateGroup();
  const [isSaving, setIsSaving] = useState(false);
  const [failure, setFailure] = useState<{ dn: string; message: string } | null>(null);
  const manager = useDirectoryNames(group?.managedBy ? [group.managedBy] : []).names.get(group?.managedBy.toLowerCase() ?? '');

  // Another group opens in the same list, with its search and filters.
  const params = useSearchParams().toString();
  const hrefOf = useCallback(
    (dn: string) => {
      const next = new URLSearchParams(params);
      next.set('id', dn);
      return `/dashboard/groups?${next}`;
    },
    [params]
  );

  const focusAdd = () => {
    const field = document.getElementById(ADD_MEMBER_ID);
    field?.closest('.scroll-mt-14')?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    field?.focus({ preventScroll: true });
  };
  const isAddWanted = !!addTo && isFresh && addTo === group?.dn;
  useEffect(() => {
    if (!isAddWanted) return;
    // The dialog or menu that led here first gives the focus back.
    const timer = setTimeout(() => {
      focusAdd();
      onAddReady?.();
    }, 200);
    return () => clearTimeout(timer);
  }, [isAddWanted, onAddReady]);

  // The link to another group goes with the lines it stood in, and the table takes the
  // focus when the new group is not one of its rows. Then the title is the place to go on.
  const isInList = !!row;
  const shownId = useRef(id);
  useEffect(() => {
    const isNext = !!shownId.current && !!id && shownId.current !== id;
    shownId.current = id;
    if (!isNext) return;
    const timer = setTimeout(() => {
      if (!isInList || document.activeElement === document.body) document.querySelector<HTMLElement>('[data-inspector] h2')?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, [id, isInList]);

  const save = async (target: GroupRow) => {
    setIsSaving(true);
    setFailure(null);
    try {
      const { warnings } = await update.mutateAsync({ dn: target.dn, changes: edit.changes });
      // Members are not guessed, so the group is read again before its changes go.
      await detail.refetch({ cancelRefetch: false });
      edit.clear();
      if (warnings.length > 0) setFailure({ dn: target.dn, message: `Not everything was saved. ${warnings.join('. ')}` });
      else addToast('success', `${target.name} saved`);
    } finally {
      setIsSaving(false);
    }
  };

  const submit = () => {
    if (!group) return;
    const { addMembers = [], removeMembers = [] } = edit.changes;
    if (!isTierZeroGroup(group.dn) || addMembers.length + removeMembers.length === 0) {
      return void save(group).catch((problem) => setFailure({ dn: group.dn, message: errorMessage(problem) }));
    }
    void confirm({
      title: `Change the members of ${group.name}?`,
      body: addMembers.length > 0 ? 'This is a Tier-0 group. Whoever you add controls the domain.' : 'This is a Tier-0 group. Whoever you remove can no longer manage the domain through it.',
      confirmLabel: 'Change members',
      action: () => save(group),
    });
  };

  if (!group) {
    const { error } = detail;
    const isGone = error?.code === 'not_found';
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
            title={isGone ? 'This group was not found' : 'This group could not be loaded'}
            message={isGone ? 'It may have been deleted, renamed or moved.' : error.message}
            onRetry={isGone ? undefined : () => void detail.refetch()}
            variant="compact"
          />
        ) : (
          <div className="-mx-5 border-t border-[var(--color-border-primary)] px-5 pt-4">
            {[120, 96, 144, 110, 132, 88].map((width) => (
              <div key={width} className="flex h-9 items-center gap-2.5">
                <Skeleton width={16} height={16} />
                <Skeleton width={width} height={10} />
              </div>
            ))}
          </div>
        )}
      </Inspector>
    );
  }

  const hasOwnLogonName = group.samAccountName.toLowerCase() !== group.name.toLowerCase();
  const managerName = manager?.name || (group.managedBy && rdnValue(group.managedBy));
  const managerHref =
    manager?.kind === 'user' ? `/dashboard/users?id=${encodeURIComponent(manager.samAccountName)}` : manager?.kind === 'group' ? hrefOf(manager.dn) : undefined;
  const facts: InspectorFact[] = [
    { label: FACTS[0], value: group.groupType },
    { label: FACTS[1], value: SCOPE_LABELS[group.groupScope] },
    {
      label: FACTS[2],
      value: managerHref ? <Link href={managerHref} scroll={false} className="inline-link hover:underline">{managerName}</Link> : managerName || null,
      title: group.managedBy || undefined,
    },
    { label: FACTS[3], value: containerPath(parentDn(group.dn)), title: parentDn(group.dn) },
  ];

  const button = (action: GroupAction, label: string, onClick = () => onAction(action, group)) =>
    rights.offers(action) && (
      <Button
        variant="outline"
        size="sm"
        disabledReason={rights.reason(action, group)}
        isLoading={running?.dn === group.dn && running.action === action}
        onClick={onClick}
      >
        {label}
      </Button>
    );
  const count = group.memberCount + edit.draft.addMembers.length - edit.draft.removeMembers.length;
  const readError = detail.isError && (
    <span className="flex items-center justify-between gap-3">
      <span>The group could not be read again: {detail.error.message}</span>
      <Button variant="outline" size="xs" onClick={() => void detail.refetch()}>
        Try again
      </Button>
    </span>
  );
  const memberReason = rights.can('canEditGroups') ? rights.reason('add-members', group) : undefined;

  return (
    <>
      <Inspector
        open={!!id}
        onClose={onClose}
        objectKey={group.dn}
        icon={<GroupIcon type={group.groupType} />}
        title={group.name}
        badge={isTierZeroGroup(group.dn) && <Tier0Badge size="sm" />}
        // Most groups have one name for both, and then the line says what the group is for.
        logonName={hasOwnLogonName ? group.samAccountName : undefined}
        subtitle={!hasOwnLogonName && group.description ? <span className="truncate" title={group.description}>{group.description}</span> : undefined}
        onPrevious={onPrevious}
        onNext={onNext}
        actions={
          (rights.offers('add-members') || rights.offers('export-members')) && (
            <>
              {button('add-members', 'Add members', focusAdd)}
              {button('export-members', 'Export members')}
              {rights.offers('delete') && (
                <DropdownMenu
                  align="end"
                  aria-label="More actions"
                  trigger={<IconButton variant="outline" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label="More actions" />}
                >
                  <DropdownMenuItem icon={<Trash2 />} variant="danger" disabledReason={rights.reason('delete', group)} onSelect={() => onAction('delete', group)}>
                    Delete
                  </DropdownMenuItem>
                </DropdownMenu>
              )}
            </>
          )
        }
        facts={facts}
        sections={[
          {
            id: 'members',
            label: 'Members',
            count: memberCountText({ memberCount: count, membersArePartial: group.membersArePartial }),
            content: (
              <div inert={isWaiting}>
                <GroupMembersSection group={group} edit={edit} canChange={canChangeMembers} note={memberReason && `${memberReason}.`} hrefOf={hrefOf} />
              </div>
            ),
          },
          {
            id: 'details',
            label: 'Details',
            content: (
              <div inert={isWaiting}>
                <GroupDetailsSection group={group} edit={edit} managerName={managerName} readOnly={readOnly} />
              </div>
            ),
          },
          {
            id: 'member-of',
            label: 'Member of',
            count: group.memberOf.length,
            content: <GroupParentsSection group={group} hrefOf={hrefOf} />,
          },
        ]}
        changes={edit.count}
        onSave={canEdit ? submit : undefined}
        onDiscard={() => {
          edit.clear();
          setFailure(null);
        }}
        isSaving={isSaving}
        error={(failure?.dn === group.dn && failure.message) || readError || undefined}
      />
      {confirmDialog}
    </>
  );
}
