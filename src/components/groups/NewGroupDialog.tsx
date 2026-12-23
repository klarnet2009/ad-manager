'use client';

import { useEffect, useState, type ReactNode } from 'react';
import DirectoryPicker, { type DirectoryEntry } from '@/components/directory/DirectoryPicker';
import { useTakenName } from '@/components/directory/useTakenName';
import { FormDialog, Input, SegmentedControl, useToast } from '@/components/ui';
import { FIELD_HELP, FIELD_LABEL } from '@/components/ui/classes';
import { useCreateGroup, useOus } from '@/lib/query';
import type { GroupRow } from '@/lib/types/dto';
import { isSameDn } from '@/lib/utils/dn-scope';
import { lastOu, rememberOu } from '@/lib/utils/last-ou';
import { SCOPE_LABELS } from './group-text';

const TYPES = [
  { value: 'Security', label: 'Security' },
  { value: 'Distribution', label: 'Distribution' },
] as const satisfies { value: GroupRow['groupType']; label: string }[];
const SCOPES = (['Global', 'DomainLocal', 'Universal'] as const).map((value) => ({ value, label: SCOPE_LABELS[value] }));

const TYPE_HELP: Record<GroupRow['groupType'], string> = {
  Security: 'Gives its members permissions. It can receive mail too.',
  Distribution: 'Only for mail. It cannot be given permissions.',
};
const SCOPE_HELP: Record<GroupRow['groupScope'], string> = {
  Global: 'Members from this domain, permissions anywhere in the forest.',
  DomainLocal: 'Members from any trusted domain, permissions in this domain only.',
  Universal: 'Members from the whole forest, permissions anywhere in it.',
};

/** What the server and AD refuse in a group name. */
function nameError(name: string): string | undefined {
  if (!name) return 'Enter a name';
  if (name.length > 64) return 'At most 64 characters';
  if (/["/\\[\]:;|=,+*?<>]/.test(name)) return 'Without " / \\ [ ] : ; | = , + * ? < >';
  return name.endsWith('.') ? 'No dot at the end' : undefined;
}

interface NewGroupDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Chosen first: the OU that the list is filtered by. */
  ou?: string;
  onCreated: (group: GroupRow) => void;
}

/** A new group on one page. Its members are added in the inspector, which opens next. */
export default function NewGroupDialog({ isOpen, onClose, ou: startOu, onCreated }: NewGroupDialogProps) {
  const { addToast } = useToast();
  const create = useCreateGroup();
  const ous = useOus();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupType, setGroupType] = useState<GroupRow['groupType']>('Security');
  const [groupScope, setGroupScope] = useState<GroupRow['groupScope']>('Global');
  const [chosenOu, setChosenOu] = useState(startOu || lastOu('group'));
  const [manager, setManager] = useState<DirectoryEntry | null>(null);
  const [tried, setTried] = useState(false);
  const taken = useTakenName(name.trim());
  const [created, setCreated] = useState<GroupRow | null>(null);
  // Only when the dialog has let go: until then it holds back whatever changes the open object.
  useEffect(() => {
    if (isOpen || !created) return;
    setCreated(null);
    onCreated(created);
  }, [isOpen, created, onCreated]);

  // The remembered OU may be gone.
  const known = ous.data?.ous;
  const ou = chosenOu && (!known || known.some((item) => isSameDn(item.dn, chosenOu))) ? chosenOu : '';
  const errors = {
    name: nameError(name.trim()),
    ou: !ou && known?.length !== 0 ? 'Choose where to create the group' : undefined,
  };

  const submit = async () => {
    setTried(true);
    if (errors.name || errors.ou) return;
    const answer = await create.mutateAsync({
      name: name.trim(),
      description: description.trim() || undefined,
      groupType,
      groupScope,
      managedBy: manager?.dn,
      ou: ou || undefined,
    }).catch(taken.refuse);
    if (!answer) return;
    const { group, warnings } = answer;
    rememberOu('group', ou);
    if (warnings.length > 0) addToast('warning', warnings.join('. '), { title: `${group.name} created`, isPersistent: true });
    else addToast('success', `${group.name} created`);
    setCreated(group);
    onClose();
  };

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      title="New group"
      isDirty={!!(name || description || manager)}
      onSubmit={submit}
      submitLabel="Create group"
    >
      <div className="space-y-4">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} error={tried ? errors.name ?? taken.error : undefined} data-autofocus="" />
        <Input label="Description" maxLength={1024} value={description} onChange={(e) => setDescription(e.target.value)} />
        <Choice label="Type" help={TYPE_HELP[groupType]}>
          <SegmentedControl aria-label="Type" fullWidth options={[...TYPES]} value={groupType} onValueChange={setGroupType} />
        </Choice>
        <Choice label="Scope" help={SCOPE_HELP[groupScope]}>
          <SegmentedControl aria-label="Scope" fullWidth options={SCOPES} value={groupScope} onValueChange={setGroupScope} />
        </Choice>
        <DirectoryPicker label="Organizational unit" kinds={['ou']} value={ou ? { dn: ou } : null} onChange={(entry) => setChosenOu(entry?.dn ?? '')} error={tried ? errors.ou : undefined} />
        <DirectoryPicker label="Managed by" placeholder="Search people and groups" kinds={['user', 'group']} value={manager} onChange={setManager} />
      </div>
    </FormDialog>
  );
}

function Choice({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div>
      <span className={FIELD_LABEL} aria-hidden="true">
        {label}
      </span>
      {children}
      <p className={FIELD_HELP}>{help}</p>
    </div>
  );
}
