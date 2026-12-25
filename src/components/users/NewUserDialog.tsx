'use client';

import { useRef, useState, type ReactNode } from 'react';
import DirectoryPicker, { type PickedEntry } from '@/components/directory/DirectoryPicker';
import { Alert, Button, Checkbox, CopyButton, FormDialog, Input, Select } from '@/components/ui';
import { containerPath, useCreateUser, useOus, useUpnSuffixes } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { isInDomainControllersOu, isSameDn } from '@/lib/utils/dn-scope';
import { FIELD_LIMITS } from '@/lib/utils/field-limits';
import { lastOu, rememberOu } from '@/lib/utils/last-ou';
import { suggestLogonName } from '@/lib/utils/person-name';
import { IssuedPassword, LEAVE_WITHOUT_COPY, NewPasswordField, useCopiedPassword, useNewPassword } from './NewPassword';
import { useRefusedField } from './useRefusedField';

const REFUSABLE = ['givenName', 'sn', 'displayName', 'samAccountName', 'userPrincipalName', 'password'] as const;
const tooLong = (text: string, limit: number) => (text.trim().length > limit ? `At most ${limit} characters` : undefined);

interface NewUserDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Chosen first: the OU that the list is filtered by. */
  ou?: string;
  /** Members of a group may be set by administrators only. */
  canSetGroups: boolean;
  onOpenUser: (samAccountName: string) => void;
}

/** A new account on one page: who, where, and how the person gets in. */
export default function NewUserDialog({ isOpen, onClose, ou: startOu, canSetGroups, onOpenUser }: NewUserDialogProps) {
  const create = useCreateUser();
  const ous = useOus();
  const suffixes = useUpnSuffixes();
  const password = useNewPassword();
  const copied = useCopiedPassword();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  // Filled from the names until somebody writes into them.
  const [ownDisplayName, setOwnDisplayName] = useState<string | null>(null);
  const [ownLogonName, setOwnLogonName] = useState<string | null>(null);
  const [ownUpnPrefix, setOwnUpnPrefix] = useState<string | null>(null);
  const [suffix, setSuffix] = useState('');
  const [chosenOu, setChosenOu] = useState(startOu || lastOu('user'));
  const [mustChange, setMustChange] = useState(true);
  const [groups, setGroups] = useState<PickedEntry[]>([]);
  const [copyNote, setCopyNote] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [result, setResult] = useState<{ user: UserRow; warnings: string[]; password: string } | null>(null);
  const openAfter = useRef(false);

  const displayName = ownDisplayName ?? [firstName, lastName].map((part) => part.trim()).filter(Boolean).join(' ');
  const logonName = ownLogonName ?? suggestLogonName(firstName, lastName);
  const upnPrefix = ownUpnPrefix ?? logonName;
  const domains = suffixes.data ?? [];
  const domain = suffix || domains[0] || '';
  // The remembered OU may be gone.
  const known = ous.data?.ous;
  const ou = chosenOu && (!known || known.some((item) => isSameDn(item.dn, chosenOu))) ? chosenOu : '';

  const refused = useRefusedField(REFUSABLE, [firstName, lastName, displayName, logonName, upnPrefix, domain, ou, password.value].map((part) => part.trim()).join('\n'));

  const errors = {
    givenName: tooLong(firstName, FIELD_LIMITS.givenName),
    sn: tooLong(lastName, FIELD_LIMITS.sn),
    displayName: !displayName.trim() ? 'Enter a name' : tooLong(displayName, FIELD_LIMITS.cn),
    samAccountName: !logonName.trim()
      ? 'Enter a username'
      : !/^[a-zA-Z0-9._ -]{1,20}$/.test(logonName.trim())
        ? 'At most 20 letters, figures, dots, dashes'
        : logonName.trim().endsWith('.')
          ? 'A username cannot end with a dot'
          : undefined,
    userPrincipalName: /[\s@]/.test(upnPrefix.trim()) ? 'No spaces and no @ before the domain' : undefined,
    ou: !ou && known?.length !== 0 ? 'Choose where to create the account' : undefined,
    password: !password.isValid ? 'The password does not meet the rules below' : undefined,
  };
  const shown: Partial<typeof errors> = { ...refused.errors, ...(tried && Object.fromEntries(Object.entries(errors).filter(([, text]) => text))) };
  const isForControllers = !!ou && isInDomainControllersOu(ou);

  const submit = async () => {
    setTried(true);
    if (Object.values(errors).some(Boolean)) return;
    const answer = await create.mutateAsync({
      givenName: firstName.trim(),
      sn: lastName.trim(),
      displayName: displayName.trim(),
      samAccountName: logonName.trim(),
      userPrincipalName: upnPrefix.trim() && domain ? `${upnPrefix.trim()}@${domain}` : '',
      password: password.value,
      mustChangePassword: mustChange,
      ou: ou || undefined,
      memberOf: groups.map((group) => group.dn),
    }).catch(refused.refuse);
    if (!answer) return;
    rememberOu('user', ou);
    setResult({ ...answer, password: password.value });
    await copied.copy(password.value);
  };

  if (result) {
    const { user, warnings, password: issued } = result;
    return (
      <FormDialog
        isOpen={isOpen}
        onClose={() => {
          onClose();
          if (openAfter.current) onOpenUser(user.samAccountName);
        }}
        title={`${user.name} created`}
        description={ou ? `In ${containerPath(ou)}` : undefined}
        isDirty={copied.state !== 'copied'}
        question={LEAVE_WITHOUT_COPY}
        onSubmit={() => {}}
        submitLabel="Done"
        footer={(close) => {
          const leave = (open: boolean) => () => {
            openAfter.current = open;
            close();
          };
          return (
            <>
              <Button key="open" variant="outline" onClick={leave(true)}>
                Open user
              </Button>
              <Button key="done" onClick={leave(false)} autoFocus>
                Done
              </Button>
            </>
          );
        }}
      >
        <div className="space-y-4">
          <dl className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-y-1 text-sm">
            <dt className="text-[var(--color-text-secondary)]">Username</dt>
            <dd className="flex h-7 items-center gap-1 font-mono text-[0.8125rem]">
              <span className="truncate">{user.samAccountName}</span>
              <CopyButton value={user.samAccountName} label="Copy username" />
            </dd>
            {user.userPrincipalName && (
              <>
                <dt className="text-[var(--color-text-secondary)]">User principal name</dt>
                <dd className="flex h-7 items-center gap-1 font-mono text-[0.8125rem]">
                  <span className="truncate">{user.userPrincipalName}</span>
                  <CopyButton value={user.userPrincipalName} label="Copy user principal name" />
                </dd>
              </>
            )}
          </dl>
          <IssuedPassword password={issued} copied={copied} />
          {warnings.length > 0 && <Alert variant="warning" title="Not everything was saved" description={warnings.join('. ')} />}
          {mustChange && <p className="text-sm text-[var(--color-text-secondary)]">The person chooses a new password at the first logon.</p>}
        </div>
      </FormDialog>
    );
  }

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      title="New user"
      isDirty={!!(firstName || lastName || ownDisplayName || ownLogonName || groups.length > 0)}
      onSubmit={submit}
      submitLabel="Create and copy password"
      // One line beside the buttons, also with a long path.
      note={
        ou && (
          <span title={containerPath(ou)} className="block truncate sm:max-w-48">
            Will be created in <strong className="font-medium text-[var(--color-text-primary)]">{containerPath(ou)}</strong>
          </span>
        )
      }
    >
      <Part title="Person">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="First name" value={firstName} onChange={(e) => setFirstName(e.target.value)} error={shown.givenName} data-autofocus="" />
          <Input label="Last name" value={lastName} onChange={(e) => setLastName(e.target.value)} error={shown.sn} />
        </div>
        <Input label="Display name" value={displayName} onChange={(e) => setOwnDisplayName(e.target.value)} error={shown.displayName} />
        <div className="grid items-start gap-3 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
          <Input label="Username" className="font-mono sm:text-[0.8125rem]" autoCapitalize="none" spellCheck={false} value={logonName} onChange={(e) => setOwnLogonName(e.target.value)} error={shown.samAccountName} />
          <div role="group" aria-label="User principal name" className="flex items-end">
            <Input
              label="User principal name"
              containerClassName="min-w-0 flex-1"
              className={domains.length > 0 ? 'rounded-e-none font-mono sm:text-[0.8125rem]' : 'font-mono sm:text-[0.8125rem]'}
              autoCapitalize="none"
              spellCheck={false}
              value={upnPrefix}
              onChange={(e) => setOwnUpnPrefix(e.target.value)}
              error={shown.userPrincipalName}
            />
            {domains.length === 1 && (
              <span className="flex h-[var(--control-h)] items-center rounded-e-[var(--radius-md)] border border-s-0 border-[var(--color-border-control)] px-2.5 text-sm text-[var(--color-text-secondary)] pointer-coarse:h-11">
                @{domain}
              </span>
            )}
            {domains.length > 1 && (
              <Select aria-label="Domain of the user principal name" value={domain} onChange={(e) => setSuffix(e.target.value)} containerClassName="min-w-0 flex-1" className="rounded-s-none border-s-0">
                {domains.map((name) => (
                  <option key={name} value={name}>
                    @{name}
                  </option>
                ))}
              </Select>
            )}
          </div>
        </div>
      </Part>
      <Part title="Where">
        <DirectoryPicker label="Organizational unit" kinds={['ou']} value={ou ? { dn: ou } : null} onChange={(entry) => setChosenOu(entry?.dn ?? '')} error={shown.ou} />
        {isForControllers && <Alert variant="warning">This OU holds the domain controllers. The account would get their policies. Choose another OU for a person.</Alert>}
      </Part>
      <Part title="Access">
        <NewPasswordField label="Password" password={password} error={shown.password} />
        <Checkbox label="Must be changed at the first logon" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />
        {canSetGroups ? (
          <>
            <DirectoryPicker label="Groups" multiple kinds={['group']} value={groups} onChange={setGroups} />
            <div>
              <DirectoryPicker
                label="Copy groups from a colleague"
                kinds={['user']}
                value={null}
                onChange={(entry) => {
                  const theirs = entry?.memberOf ?? [];
                  const added = theirs.filter((dn) => !groups.some((group) => isSameDn(group.dn, dn)));
                  setGroups([...groups, ...added.map((dn) => ({ dn, name: rdnValue(dn), kind: 'group' as const }))]);
                  setCopyNote(theirs.length === 0 ? `${entry?.name} has no groups besides the primary group.` : `${added.length} added from ${entry?.name}.`);
                }}
              />
              <p role="status" className="mt-1.5 min-h-4 text-xs text-[var(--color-text-secondary)]">{copyNote}</p>
            </div>
          </>
        ) : (
          <p className="text-xs text-[var(--color-text-secondary)]">Only administrators can add the account to groups.</p>
        )}
      </Part>
    </FormDialog>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-[var(--color-border-primary)] pt-4 pb-5 first:border-0 first:pt-0 last:pb-0">
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
