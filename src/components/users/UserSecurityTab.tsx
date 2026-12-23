'use client';

import { useEffect, useId, useState, type ChangeEvent, type ReactNode } from 'react';
import { Copy, Check } from 'lucide-react';
import { Button, Switch, useToast } from '@/components/ui';
import DateTime from '@/components/ui/DateTime';
import { toAdTimeIso } from '@/lib/utils/ad-time';
import { buildAccountStatus, type PasswordPolicySource } from '@/lib/utils/account-status';
import { csrfFetch } from '@/lib/utils/csrf-client';

export interface UserSecurityData {
  id?: string;
  samAccountName?: string;
  enabled: boolean;
  passwordNeverExpires?: boolean;
  mustChangePassword?: boolean;
  lastLogon?: string;
  whenCreated?: string;
  pwdLastSet?: string | null;
  accountExpires?: string | null;
  userAccountControl?: number;
  isLockedOut?: boolean;
  [key: string]: any;
}

export interface UserSecurityTabProps {
  formData: UserSecurityData;
  handleChange: (field: string, value: any) => void;
  isNew?: boolean;
  password?: string;
  setPassword?: (val: string) => void;
  confirmPassword?: string;
  setConfirmPassword?: (val: string) => void;
  disabled?: boolean;
  errors?: Record<string, string | undefined>;
  disableEnabled?: boolean;
  disableFlags?: boolean;
}

export default function UserSecurityTab({
  formData,
  handleChange,
  isNew = false,
  disabled = false,
  disableEnabled = false,
  disableFlags = false,
}: UserSecurityTabProps) {
  const { addToast } = useToast();
  const [copiedDn, setCopiedDn] = useState(false);
  const [policy, setPolicy] = useState<PasswordPolicySource>({});
  const flagsLegendId = useId();

  useEffect(() => {
    if (isNew) return;
    let cancelled = false;
    csrfFetch('/api/domains/password-policy')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || data.error) return;
        setPolicy({
          maxAgeDays: data.maxAgeDays ?? null,
          minAgeDays: typeof data.minAgeDays === 'number' ? data.minAgeDays : 0,
        });
      })
      .catch(() => {
        /* Status still renders account-local facts without domain policy. */
      });
    return () => {
      cancelled = true;
    };
  }, [isNew]);

  const handleCopyDn = async () => {
    const dn = formData.id || formData.dn || '';
    if (!dn) return;
    // navigator.clipboard is undefined over plain HTTP, so the call itself can throw.
    try {
      await navigator.clipboard.writeText(dn);
      setCopiedDn(true);
      setTimeout(() => setCopiedDn(false), 2000);
    } catch {
      addToast('error', 'Copy failed. Select the DN and copy it.');
    }
  };

  const setFlag = (field: string, checked: boolean) => {
    handleChange(field, checked);
    if (field === 'mustChangePassword' && checked) {
      handleChange('passwordNeverExpires', false);
    }
    if (field === 'passwordNeverExpires' && checked) {
      handleChange('mustChangePassword', false);
    }
  };

  return (
    <div className="space-y-6">
      <fieldset className="min-w-0 divide-y divide-[var(--color-border-primary)] border-0 p-0">
        <legend id={flagsLegendId} className="sr-only">
          Account options
        </legend>
        <FlagRow
          name="enabled"
          title="Account enabled"
          description="Allows interactive and network logon."
          checked={formData.enabled ?? true}
          onCheckedChange={(checked) => setFlag('enabled', checked)}
          disabled={disabled || disableEnabled}
        />
        <FlagRow
          name="mustChangePassword"
          title="User must change password at next logon"
          description="Requires a new password at the next interactive logon."
          checked={formData.mustChangePassword ?? false}
          onCheckedChange={(checked) => setFlag('mustChangePassword', checked)}
          disabled={disabled || disableFlags}
        />
        <FlagRow
          name="passwordNeverExpires"
          title="Password never expires"
          description="Exempts this account from the maximum password age of the domain."
          checked={formData.passwordNeverExpires ?? false}
          onCheckedChange={(checked) => setFlag('passwordNeverExpires', checked)}
          disabled={disabled || disableFlags}
        />
      </fieldset>

      {!isNew && (
        <section aria-labelledby="section-status-facts-heading">
          <h3 id="section-status-facts-heading" className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">
            Status
          </h3>
          <dl className="m-0 grid grid-cols-1 gap-x-10 sm:grid-cols-2">
            {buildAccountStatus(formData, policy).map((fact) => (
              <Fact key={fact.label} label={fact.label}>
                {fact.value}
              </Fact>
            ))}
            <Fact label="Last logon">
              <DateTime value={toAdTimeIso(formData.lastLogon)} empty="Never" />
            </Fact>
            <Fact label="When created">
              <DateTime value={toAdTimeIso(formData.whenCreated)} />
            </Fact>
          </dl>
          {formData.id && (
            <div className="mt-3">
              <p className="text-sm text-[var(--color-text-secondary)]">Distinguished name (DN)</p>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 select-all break-all font-mono text-xs text-[var(--color-text-primary)]">
                  {formData.id}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleCopyDn}
                  className="min-w-26 shrink-0"
                  leftIcon={copiedDn ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                >
                  {copiedDn ? 'Copied' : 'Copy DN'}
                </Button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function FlagRow({
  name,
  title,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  name: string;
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  const id = useId();
  const descId = `${id}-desc`;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-3 first-of-type:pt-0">
      <label
        htmlFor={id}
        className="min-w-0 cursor-pointer text-sm font-medium text-[var(--color-text-primary)]"
      >
        {title}
      </label>
      <Switch
        id={id}
        name={name}
        checked={checked}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onCheckedChange(event.target.checked)}
        disabled={disabled}
        aria-describedby={descId}
        containerClassName="col-start-2 row-start-1 row-span-2 shrink-0 self-center"
      />
      <p id={descId} className="col-start-1 mt-0.5 text-xs leading-5 text-[var(--color-text-secondary)]">
        {description}
      </p>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="text-[var(--color-text-secondary)]">{label}</dt>
      <dd className="m-0 text-end tabular-nums text-[var(--color-text-primary)]">{children}</dd>
    </div>
  );
}
