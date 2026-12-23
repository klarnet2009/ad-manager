'use client';

import { useState } from 'react';
import { FormDialog, Input, OUTreeDropdown } from '@/components/ui';
import { useTakenName } from '@/components/directory/useTakenName';
import { ApiError, containerPath, useCreateOu, useDescribeOu, useMoveOu, useOus, useRenameOu } from '@/lib/query';
import type { OuRow } from '@/lib/types/dto';
import { parentDn } from '@/lib/utils/dn-helpers';
import { isDnUnderBase, isSameDn } from '@/lib/utils/dn-scope';

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
}

/** An OU or the domain itself. */
function PlaceField({ label, value, onChange, without, autoFocus }: { label: string; value: string; onChange: (dn: string) => void; without?: string; autoFocus?: boolean }) {
  const { data, isLoading } = useOus();
  return (
    <OUTreeDropdown
      label={label}
      // An OU cannot go into itself.
      ous={(data?.ous ?? []).filter((ou) => !without || !isDnUnderBase(ou.dn, without))}
      isLoading={isLoading}
      root={data?.baseDn}
      value={value}
      onChange={onChange}
      autoFocus={autoFocus}
    />
  );
}

export function NewOuDialog({ isOpen, onClose, parent: start, onCreated }: DialogProps & { parent: string; onCreated: (ou: OuRow, warnings: string[]) => void }) {
  const create = useCreateOu();
  const [name, setName] = useState('');
  const [parent, setParent] = useState(start);
  const [description, setDescription] = useState('');
  const taken = useTakenName(`${name.trim()}\n${parent}`);
  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title="New OU"
      submitLabel="Create OU"
      canSubmit={!!name.trim()}
      isDirty={!!(name || description)}
      onSubmit={async () => {
        const created = await create.mutateAsync({ name: name.trim(), parentDn: parent, description: description.trim() || undefined }).catch(taken.refuse);
        if (!created) return;
        onCreated(created.ou, created.warnings);
        onClose();
      }}
    >
      <div className="space-y-4">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} error={taken.error} maxLength={64} autoComplete="off" data-autofocus="" />
        <PlaceField label="Create in" value={parent} onChange={setParent} />
        <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1024} autoComplete="off" />
      </div>
    </FormDialog>
  );
}

export function EditOuDialog({ isOpen, onClose, ou, onDescribed, onRenamed }: DialogProps & {
  ou: OuRow;
  onDescribed: () => void;
  onRenamed: (newDn: string, name: string) => void;
}) {
  const describe = useDescribeOu();
  const rename = useRenameOu();
  const [name, setName] = useState(ou.name);
  const [description, setDescription] = useState(ou.description);
  /** Saved here already, in case the new name is refused afterwards. */
  const [saved, setSaved] = useState(ou.description);
  const isRenamed = name.trim() !== ou.name;
  const isDescribed = description.trim() !== saved;
  const taken = useTakenName(name.trim());
  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title={`Edit ${ou.name}`}
      submitLabel={isRenamed && !isDescribed ? 'Rename OU' : 'Save changes'}
      canSubmit={!!name.trim() && (isRenamed || isDescribed)}
      isDirty={isRenamed || isDescribed}
      onSubmit={async () => {
        // The description first: a new name changes the DN.
        if (isDescribed) {
          await describe.mutateAsync({ dn: ou.dn, description: description.trim() });
          setSaved(description.trim());
        }
        if (isRenamed) {
          const renamed = await rename
            .mutateAsync({ dn: ou.dn, name: name.trim() })
            .catch((error: ApiError) => {
              throw isDescribed ? new ApiError(`The description was saved, the name was not. ${error.message}`, error) : error;
            })
            .catch(taken.refuse);
          if (!renamed) return;
          onRenamed(renamed.newDn, name.trim());
        } else onDescribed();
        onClose();
      }}
    >
      <div className="space-y-4">
        <Input
          label="Name"
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
          maxLength={64}
          autoComplete="off"
          data-autofocus=""
          error={taken.error}
          helperText="A new name changes the DN of the OU and of everything in it. Scripts and applications that use the old DN stop finding it."
        />
        <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1024} autoComplete="off" />
      </div>
    </FormDialog>
  );
}

export function MoveOuDialog({ isOpen, onClose, ou, onMoved }: DialogProps & { ou: OuRow; onMoved: (newDn: string) => void }) {
  const move = useMoveOu();
  const from = parentDn(ou.dn);
  const [target, setTarget] = useState('');
  const isThere = !!target && isSameDn(target, from);
  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      size="sm"
      title={`Move ${ou.name}`}
      description={`Now in ${containerPath(from)}. Everything in the OU moves with it. Other Group Policies and permissions may apply to its users and computers.`}
      submitLabel="Move OU"
      canSubmit={!!target && !isThere}
      onSubmit={async () => {
        const { newDn } = await move.mutateAsync({ dn: ou.dn, parentDn: target });
        onMoved(newDn);
        onClose();
      }}
    >
      <PlaceField autoFocus label="Move to" value={target} onChange={setTarget} without={ou.dn} />
      <p className="mt-1.5 min-h-4 text-xs text-[var(--color-text-secondary)]">{isThere && 'Already there.'}</p>
    </FormDialog>
  );
}
