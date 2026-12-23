'use client';

import { InlineField, InlineRow, InlineText } from '@/components/ui';
import type { GpoDetail, GpoRow, GpoStatus } from '@/lib/types/dto';
import { POLICY_STATUS_OPTIONS } from './policy-text';
import type { PolicyDraft } from './usePolicyDraft';

/** What can be changed here, and what identifies the policy elsewhere. */
export function PolicyDetailsSection({ gpo, edit, error, readOnly }: { gpo: GpoRow & Partial<GpoDetail>; edit: PolicyDraft; error?: string; readOnly: boolean }) {
  const { values, changes } = edit;
  return (
    <div className="space-y-4">
      <div>
        <InlineField
          label="Name"
          value={values.displayName}
          onChange={(e) => edit.set({ displayName: e.target.value })}
          changed={changes.displayName !== undefined}
          error={error}
          maxLength={256}
          readOnly={readOnly}
        />
        <InlineField
          as="textarea"
          label="Description"
          value={values.description}
          onChange={(e) => edit.set({ description: e.target.value })}
          changed={changes.description !== undefined}
          maxLength={1024}
          readOnly={readOnly}
        />
        <InlineField
          as="select"
          label="Status"
          value={values.status}
          onChange={(e) => edit.set({ status: e.target.value as GpoStatus })}
          changed={changes.status !== undefined}
          disabled={readOnly}
        >
          {POLICY_STATUS_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </InlineField>
      </div>
      <div>
        <InlineRow label="Distinguished name">
          <InlineText mono copy={{ value: gpo.distinguishedName, label: 'Copy distinguished name' }}>{gpo.distinguishedName}</InlineText>
        </InlineRow>
        <InlineRow label="SYSVOL path">
          <InlineText mono copy={{ value: gpo.sysvolPath ?? '', label: 'Copy SYSVOL path' }}>{gpo.sysvolPath}</InlineText>
        </InlineRow>
      </div>
    </div>
  );
}

/** Which kinds of settings the policy holds. Their values are in SYSVOL, which this app does not read. */
export function PolicySettingsSection({ gpo }: { gpo: GpoRow & Partial<GpoDetail> }) {
  const sides = [
    { label: 'Computer', kinds: gpo.machineSettings, isOff: gpo.status === 'Computer Disabled' || gpo.status === 'All Disabled' },
    { label: 'User', kinds: gpo.userSettings, isOff: gpo.status === 'User Disabled' || gpo.status === 'All Disabled' },
  ];
  return (
    <div>
      {sides.map(({ label, kinds, isOff }) => (
        <InlineRow key={label} label={label}>
          <div className="px-2 py-1.5 text-[0.875rem] leading-5">
            {!kinds ? '—' : kinds.length === 0 ? <p className="text-[var(--color-text-tertiary)]">No settings</p> : (
              <ul className={isOff ? 'space-y-1 text-[var(--color-text-secondary)]' : 'space-y-1'}>
                {kinds.map((kind) => <li key={kind}>{kind}</li>)}
              </ul>
            )}
            {!!kinds?.length && isOff && <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">Disabled, so they do not apply</p>}
          </div>
        </InlineRow>
      ))}
      <p className="pt-2 text-pretty text-[var(--color-text-secondary)]">The values are shown and edited in the Group Policy Management Console.</p>
    </div>
  );
}
