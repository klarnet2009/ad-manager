'use client';

import { useState } from 'react';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import DirectoryPicker from '@/components/directory/DirectoryPicker';
import {
  Button,
  DateTime,
  DropdownMenu,
  ErrorState,
  IconButton,
  InlineField,
  InlineRow,
  InlineText,
  Inspector,
  LINK,
  Skeleton,
  StatusBadge,
  Tier0Badge,
  useToast,
  type InspectorFact,
} from '@/components/ui';
import { containerPath, errorMessage, useComputer, useUpdateComputer, type ComputerChanges } from '@/lib/query';
import type { ComputerRow } from '@/lib/types/dto';
import { formatDateTime } from '@/lib/utils/ad-time';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';
import ComputerActionItems from './ComputerActionItems';
import { COMPUTER_ICON, computerType, isTierZeroComputer } from './computer-type';
import type { ComputerAction, ComputerRights } from './useComputerRights';

export interface ComputerInspectorProps {
  /** Logon name or DN from the address, or null when nothing is open. */
  id: string | null;
  /** The row of the list, shown until the computer itself is read. */
  row?: ComputerRow;
  onClose: () => void;
  onPrevious?: () => void;
  onNext?: () => void;
  rights: ComputerRights;
  onAction: (action: ComputerAction, computer: ComputerRow) => void;
  /** The action that runs now, for its button. */
  running?: { dn: string; action: ComputerAction } | null;
  /** What went wrong with an action on this computer. */
  failure?: { dn: string; message: string } | null;
}

const FACTS = ['Type', 'Last logon', 'Operating system', 'OU'] as const;

/** Only what differs from the computer. An empty text clears the attribute. */
export function computerChanges(computer: ComputerRow, draft: ComputerChanges): ComputerChanges {
  return Object.fromEntries(
    Object.entries(draft)
      .map(([field, value]) => [field, value.trim()] as const)
      .filter(([field, value]) => value !== computer[field as keyof ComputerChanges].trim())
  );
}

/** The open computer beside the list: read, change, and the actions on it. */
export default function ComputerInspector({ id, row, onClose, onPrevious, onNext, rights, onAction, running, failure }: ComputerInspectorProps) {
  const { addToast } = useToast();
  const detail = useComputer(id);
  const computer = detail.data ?? row;
  const isFresh = !!detail.data && !detail.isPlaceholderData;
  const canEdit = !!computer && rights.canEdit(computer);
  const readOnly = !canEdit || (detail.isError && !isFresh);

  const update = useUpdateComputer();
  const [isSaving, setIsSaving] = useState(false);
  // What was typed, and what Save said, for one computer. The next one starts afresh.
  const [edit, setEdit] = useState<{ owner: string; draft: ComputerChanges; error?: string }>({ owner: '', draft: {} });
  const owner = computer?.samAccountName ?? '';
  const { draft, error: saveError } = edit.owner === owner ? edit : { draft: {}, error: undefined };
  const changes = computer ? computerChanges(computer, draft) : {};
  const change = (next: ComputerChanges) =>
    setEdit((now) => ({ owner, draft: { ...(now.owner === owner && now.draft), ...next } }));

  const submit = async () => {
    if (!computer) return;
    setIsSaving(true);
    try {
      await update.mutateAsync({ dn: computer.dn, changes });
      await detail.refetch({ cancelRefetch: false });
      setEdit({ owner, draft: {} });
      addToast('success', `${computer.name} saved`);
    } catch (problem) {
      setEdit({ owner, draft, error: errorMessage(problem) });
    } finally {
      setIsSaving(false);
    }
  };

  if (!computer) {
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
            title={error.code === 'not_found' ? 'This computer was not found' : 'This computer could not be loaded'}
            message={error.code === 'not_found' ? 'The account may have been deleted, renamed or moved.' : error.message}
            onRetry={error.code === 'not_found' ? undefined : () => void detail.refetch()}
            variant="compact"
          />
        ) : (
          <div className="-mx-5 border-t border-[var(--color-border-primary)] px-5 pt-4">
            {[180, 96, 120, 168, 84, 140].map((width) => (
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

  const Icon = COMPUTER_ICON[computer.kind];
  const isTier0 = isTierZeroComputer(computer);
  const place = parentDn(computer.dn);
  const facts: InspectorFact[] = [
    { label: FACTS[0], value: computerType(computer) ?? null },
    { label: FACTS[1], value: computer.lastLogon ? <DateTime value={computer.lastLogon} /> : 'None on record' },
    { label: FACTS[2], value: computer.operatingSystem || null, title: computer.operatingSystem },
    { label: FACTS[3], value: containerPath(place), title: place },
  ];

  const button = (action: ComputerAction, label: string) =>
    rights.offers(action) && (
      <Button
        // One button that changes its word, so that it keeps the focus.
        key={action === 'enable' ? 'disable' : action}
        variant="outline"
        size="sm"
        disabledReason={rights.reason(action, computer)}
        isLoading={running?.dn === computer.dn && running.action === action}
        onClick={() => onAction(action, computer)}
      >
        {label}
      </Button>
    );

  const managedBy = draft.managedBy ?? computer.managedBy;
  const groups = [...computer.memberOf].sort((a, b) => rdnValue(a).localeCompare(rdnValue(b)));
  const readError = detail.isError && (
    <span className="flex items-center justify-between gap-3">
      <span>The computer could not be read again: {detail.error.message}</span>
      <Button variant="outline" size="xs" onClick={() => void detail.refetch()}>
        Try again
      </Button>
    </span>
  );

  return (
    <Inspector
      open={!!id}
      onClose={onClose}
      objectKey={computer.samAccountName}
      icon={<Icon />}
      title={computer.name}
      badge={
        (!computer.enabled || isTier0) && (
          <>
            {!computer.enabled && <StatusBadge status="disabled" />}
            {isTier0 && <Tier0Badge size="sm" />}
          </>
        )
      }
      logonName={computer.dnsHostName || computer.samAccountName}
      copyLabel={computer.dnsHostName ? 'Copy DNS host name' : undefined}
      onPrevious={onPrevious}
      onNext={onNext}
      actions={
        (rights.offers('move') || rights.offers('disable')) && (
          <>
            {button(computer.enabled ? 'disable' : 'enable', computer.enabled ? 'Disable' : 'Enable')}
            {button('move', 'Move to OU')}
            {rights.offers('delete') && (
              <DropdownMenu
                align="end"
                aria-label="More actions"
                trigger={<IconButton variant="outline" size="sm" icon={<MoreHorizontal aria-hidden="true" />} aria-label="More actions" />}
              >
                <ComputerActionItems more computer={computer} rights={rights} onAction={onAction} />
              </DropdownMenu>
            )}
          </>
        )
      }
      facts={facts}
      changes={Object.keys(changes).length}
      onSave={canEdit ? submit : undefined}
      onDiscard={() => setEdit({ owner, draft: {} })}
      isSaving={isSaving}
      error={saveError || (failure?.dn === computer.dn && failure.message) || readError || undefined}
    >
      {/* Until the computer itself is read, the fields may hold old values. They look the same and take nothing yet. */}
      <div inert={!isFresh && !detail.isError} className="-mx-5 space-y-4 border-t border-[var(--color-border-primary)] px-5 py-4">
        <div>
          <InlineField
            as="textarea"
            label="Description"
            maxLength={1024}
            value={draft.description ?? computer.description}
            // AD keeps one line. A pasted line break becomes a space.
            onChange={(e) => change({ description: e.target.value.replace(/\s*\n\s*/g, ' ') })}
            changed={changes.description !== undefined}
            readOnly={readOnly}
          />
          <InlineField
            label="Location"
            maxLength={1024}
            value={draft.location ?? computer.location}
            onChange={(e) => change({ location: e.target.value })}
            changed={changes.location !== undefined}
            readOnly={readOnly}
          />
          <InlineRow label="Managed by" changed={changes.managedBy !== undefined}>
            <DirectoryPicker
              inline
              aria-label="Managed by"
              kinds={['user', 'group']}
              placeholder={readOnly ? '—' : 'Choose a person or group'}
              disabled={readOnly}
              value={managedBy ? { dn: managedBy } : null}
              onChange={(entry) => change({ managedBy: entry?.dn ?? '' })}
            />
          </InlineRow>
        </div>
        <div>
          <InlineRow label="Logon name">
            <InlineText mono copy={{ value: computer.samAccountName, label: 'Copy logon name' }}>
              {computer.samAccountName}
            </InlineText>
          </InlineRow>
          <InlineRow label="System version">
            <InlineText>{computer.operatingSystemVersion}</InlineText>
          </InlineRow>
          <InlineRow label="Groups">
            {groups.length === 0 ? (
              <InlineText>Only the primary group</InlineText>
            ) : (
              <ul className="ps-2">
                {groups.map((dn) => (
                  <li key={dn} className="flex min-h-8 items-center pointer-coarse:min-h-11">
                    <Link
                      href={`/dashboard/groups?id=${encodeURIComponent(dn)}`}
                      title={dn}
                      className={`${LINK} min-w-0 truncate text-base sm:text-[0.875rem]`}
                    >
                      {rdnValue(dn)}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </InlineRow>
        </div>
        <div>
          <InlineRow label="Created">
            <InlineText>{computer.whenCreated && formatDateTime(computer.whenCreated)}</InlineText>
          </InlineRow>
          <InlineRow label="Last change">
            <InlineText>{computer.whenChanged && formatDateTime(computer.whenChanged)}</InlineText>
          </InlineRow>
          <InlineRow label="Distinguished name">
            <InlineText mono copy={{ value: computer.dn, label: 'Copy distinguished name' }}>
              {computer.dn}
            </InlineText>
          </InlineRow>
        </div>
      </div>
    </Inspector>
  );
}
