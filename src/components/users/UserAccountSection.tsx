'use client';

import { Checkbox, InlineField, InlineRow, InlineText } from '@/components/ui';
import type { DomainPasswordPolicy } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { accountEndText, lastAccountDay, passwordChangeableText } from '@/lib/utils/account-status';
import { formatDateTime } from '@/lib/utils/ad-time';
import type { DraftErrors, UserDraft } from './useUserDraft';

const PASSWD_NOTREQD = 0x0020;

interface UserAccountSectionProps {
  user: UserRow;
  edit: UserDraft;
  errors: DraftErrors;
  policy?: DomainPasswordPolicy;
  canChangeEnd: boolean;
  canChangeFlags: boolean;
  /** Said when this person edits accounts, but not these two options. */
  note?: string;
}

/** What decides whether the person can sign in, and what identifies the account. */
export default function UserAccountSection({ user, edit, errors, policy, canChangeEnd, canChangeFlags, note }: UserAccountSectionProps) {
  const { draft, changes } = edit;
  const lastDay = lastAccountDay(user.accountExpires);
  const endText = accountEndText(user.accountExpires);
  const isExact = user.accountExpires && !endText.startsWith('End of');
  // One rules out the other: AD does not ask for a change of a password that never expires.
  const mustChange = draft.mustChangePassword ?? user.mustChangePassword;
  const neverExpires = draft.passwordNeverExpires ?? user.passwordNeverExpires;

  return (
    <div className="space-y-4">
      <div>
        {canChangeEnd ? (
          <InlineField
            label="Account expires"
            type="date"
            emptyText="Never"
            value={draft.lastDay ?? lastDay}
            onChange={(e) => edit.change(() => ({ lastDay: e.target.value }))}
            changed={changes.accountExpiresAt !== undefined}
            error={errors.lastDay}
            hint={!(draft.lastDay ?? lastDay) ? undefined : isExact && draft.lastDay === undefined ? `Exactly on ${endText}` : 'The last day on which it works'}
          />
        ) : (
          <InlineRow label="Account expires">
            <InlineText>{endText}</InlineText>
          </InlineRow>
        )}
        <Option
          label="Password"
          text="Must be changed at the next logon"
          checked={mustChange}
          changed={changes.mustChangePassword !== undefined}
          disabled={!canChangeFlags}
          onChange={(on) => edit.change(() => ({ mustChangePassword: on, ...(on && neverExpires && { passwordNeverExpires: false }) }))}
        />
        <Option
          label=""
          text="Never expires"
          checked={neverExpires}
          changed={changes.passwordNeverExpires !== undefined}
          disabled={!canChangeFlags}
          hint={note}
          onChange={(on) => edit.change(() => ({ passwordNeverExpires: on, ...(on && mustChange && { mustChangePassword: false }) }))}
        />
      </div>
      <div>
        <InlineRow label="Password last set">
          <InlineText>{user.pwdLastSet && formatDateTime(user.pwdLastSet)}</InlineText>
        </InlineRow>
        <InlineRow label="Password changeable">
          <InlineText>{passwordChangeableText(user, policy)}</InlineText>
        </InlineRow>
        <InlineRow label="Password required">
          <InlineText>{(user.userAccountControl & PASSWD_NOTREQD) === 0 ? 'Yes' : 'No'}</InlineText>
        </InlineRow>
      </div>
      <div>
        <InlineRow label="Created">
          <InlineText>{user.whenCreated && formatDateTime(user.whenCreated)}</InlineText>
        </InlineRow>
        <InlineRow label="Last change">
          <InlineText>{user.whenChanged && formatDateTime(user.whenChanged)}</InlineText>
        </InlineRow>
        <InlineRow label="Distinguished name">
          <InlineText mono copy={{ value: user.dn, label: 'Copy distinguished name' }}>
            {user.dn}
          </InlineText>
        </InlineRow>
      </div>
    </div>
  );
}

function Option({ label, text, checked, changed, disabled, hint, onChange }: {
  label: string;
  text: string;
  checked: boolean;
  changed: boolean;
  disabled: boolean;
  hint?: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <InlineRow label={label} changed={changed} hint={hint}>
      <Checkbox className="ms-2 self-start" label={text} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </InlineRow>
  );
}
