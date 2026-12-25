'use client';

import DirectoryPicker from '@/components/directory/DirectoryPicker';
import { InlineField, InlineRow } from '@/components/ui';
import type { UserTextField } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import AliasList from './AliasList';
import { draftAliases, mailHint, type DraftErrors, type UserDraft } from './useUserDraft';

interface UserProfileSectionProps {
  user: UserRow;
  edit: UserDraft;
  errors: DraftErrors;
  readOnly: boolean;
}

/** Who the person is: names, mail, place in the company, contact. */
export default function UserProfileSection({ user, edit, errors, readOnly }: UserProfileSectionProps) {
  const { draft, changes } = edit;
  const field = (name: UserTextField, label: string, more: { type?: string; mono?: boolean; hint?: string } = {}) => (
    <InlineField
      label={label}
      value={draft.text[name] ?? user[name]}
      onChange={(e) => edit.setText(name, e.target.value)}
      changed={changes[name] !== undefined}
      error={errors[name]}
      readOnly={readOnly}
      {...more}
    />
  );
  const aliases = draftAliases(user, draft);
  const manager = draft.text.manager ?? user.manager;

  return (
    <div className="space-y-4">
      <div>
        {field('givenName', 'First name')}
        {field('sn', 'Last name')}
        {field('displayName', 'Display name')}
        {field('userPrincipalName', 'User principal name')}
        {field('description', 'Description')}
      </div>
      <div>
        {field('mail', 'Email', { hint: mailHint(user, draft) })}
        <InlineRow label="Aliases" changed={changes.proxyAddresses !== undefined}>
          <AliasList
            aliases={aliases}
            onChange={({ addresses, mail }) =>
              edit.change((now) => ({ aliases: addresses, ...(mail !== undefined && { text: { ...now.text, mail } }) }))
            }
            text={draft.newAlias}
            onTextChange={(newAlias) => edit.change(() => ({ newAlias }))}
            error={errors.newAlias}
            readOnly={readOnly}
          />
        </InlineRow>
      </div>
      <div>
        {field('title', 'Title')}
        {field('department', 'Department')}
        {field('company', 'Company')}
        <InlineRow label="Manager" changed={changes.manager !== undefined}>
          <DirectoryPicker
            inline
            aria-label="Manager"
            kinds={['user']}
            placeholder={readOnly ? '—' : 'Choose a person'}
            exclude={[user.dn]}
            excludeNote="The same person"
            disabled={readOnly}
            value={manager ? { dn: manager } : null}
            onChange={(entry) => edit.setText('manager', entry?.dn ?? '')}
          />
        </InlineRow>
        {field('physicalDeliveryOfficeName', 'Office')}
      </div>
      <div>
        {field('telephoneNumber', 'Phone', { type: 'tel' })}
        {field('mobile', 'Mobile', { type: 'tel' })}
        {field('streetAddress', 'Street')}
        {field('l', 'City')}
        {field('st', 'State or province')}
        {field('postalCode', 'Postal code')}
        {field('co', 'Country')}
      </div>
    </div>
  );
}
