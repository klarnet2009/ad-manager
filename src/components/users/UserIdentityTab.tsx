'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { Button, Input, Select, EntityCombobox } from '@/components/ui';
import ProxyAddressesEditor from './ProxyAddressesEditor';
import PolicyPasswordRequirements from './PolicyPasswordRequirements';

export interface UserIdentityData {
  samAccountName: string;
  userPrincipalName: string;
  displayName: string;
  givenName: string;
  sn: string;
  title?: string;
  department?: string;
  company?: string;
  manager?: string;
  mail?: string;
  proxyAddresses?: string[];
  telephoneNumber?: string;
  mobile?: string;
  streetAddress?: string;
  l?: string;
  st?: string;
  postalCode?: string;
  co?: string;
  [key: string]: any;
}

export interface UserIdentityTabProps {
  formData: UserIdentityData;
  handleChange: (field: string, value: any) => void;
  isNew?: boolean;
  upnPrefix: string;
  setUpnPrefix: (val: string) => void;
  upnSuffix: string;
  setUpnSuffix: (val: string | ((curr: string) => string)) => void;
  setUpnDirty: (val: boolean) => void;
  availableSuffixes: string[];
  proxyAddresses?: string[];
  onProxyAddressesChange?: (addresses: string[], newPrimary?: string) => void;
  disabled?: boolean;
  errors?: Record<string, string | undefined>;
  password?: string;
  setPassword?: (val: string) => void;
  confirmPassword?: string;
  setConfirmPassword?: (val: string) => void;
  onGeneratePassword?: () => void;
  /** The password is the generated one: show it, because it has to be handed over. */
  isGenerated?: boolean;
}

/** Fields that most edits do not touch. The closed row says what is inside, and an error opens it. */
function MoreFields({
  title,
  summary,
  hasError,
  children,
}: {
  title: string;
  summary: (string | undefined)[];
  hasError: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  // Opens on an error and never closes by itself: typing clears the error while the field has focus.
  useEffect(() => {
    if (hasError && ref.current) ref.current.open = true;
  }, [hasError]);

  return (
    <details ref={ref} className="group border-t border-[var(--color-border-primary)]">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[var(--radius-sm)] text-sm [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="h-4 w-4 shrink-0 text-[var(--color-text-tertiary)] transition-transform group-open:rotate-90 motion-reduce:transition-none"
          aria-hidden="true"
        />
        <span className="shrink-0 font-semibold text-[var(--color-text-primary)]">{title}</span>
        <span className="min-w-0 truncate text-[var(--color-text-secondary)] group-open:hidden">
          {summary.filter(Boolean).join(', ')}
        </span>
      </summary>
      <div className="space-y-4 pb-5 pt-2">{children}</div>
    </details>
  );
}

export default function UserIdentityTab({
  formData,
  handleChange,
  isNew = false,
  upnPrefix,
  setUpnPrefix,
  upnSuffix,
  setUpnSuffix,
  setUpnDirty,
  availableSuffixes = [],
  proxyAddresses = [],
  onProxyAddressesChange,
  disabled = false,
  errors = {},
  password = '',
  setPassword,
  confirmPassword = '',
  setConfirmPassword,
  onGeneratePassword,
  isGenerated = false,
}: UserIdentityTabProps) {
  const upnErrorId = useId();
  const has = (...fields: string[]) => fields.some((field) => Boolean(errors[field]));
  return (
    // Read-only values must stay readable, so a disabled field keeps its full contrast here.
    <div className="[&_input:disabled]:opacity-100 [&_select:disabled]:opacity-100">
      <section aria-label="Names" className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="First name"
            value={formData.givenName || ''}
            onChange={(e) => handleChange('givenName', e.target.value)}
            autoComplete="given-name"
            disabled={disabled}
            error={errors.givenName}
          />
          <Input
            label="Last name"
            value={formData.sn || ''}
            onChange={(e) => handleChange('sn', e.target.value)}
            autoComplete="family-name"
            disabled={disabled}
            error={errors.sn}
          />
        </div>

        <Input
          label="Display name"
          required
          value={formData.displayName || ''}
          onChange={(e) => handleChange('displayName', e.target.value)}
          autoComplete="name"
          disabled={disabled}
          error={errors.displayName}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Username (sAMAccountName)"
            required={isNew}
            className="font-mono"
            value={formData.samAccountName || ''}
            onChange={(e) => handleChange('samAccountName', e.target.value)}
            disabled={!isNew || disabled}
            autoComplete="username"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            error={errors.samAccountName}
          />

          {/* User Principal Name (UPN) composite */}
          <div role="group" aria-labelledby="upn-group-label" className="w-full">
            <span
              id="upn-group-label"
              className="block text-sm font-medium text-[var(--color-text-primary)] mb-1.5"
            >
              User Principal Name (UPN)
            </span>
            <div className="flex items-start">
              <Input
                aria-label="User principal name prefix"
                value={upnPrefix}
                onChange={(e) => {
                  setUpnPrefix(e.target.value);
                  setUpnDirty(true);
                }}
                containerClassName="flex-1 min-w-0"
                className="rounded-r-none font-mono"
                autoComplete="username"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                disabled={disabled}
                aria-invalid={errors.userPrincipalName ? true : undefined}
                aria-describedby={errors.userPrincipalName ? upnErrorId : undefined}
              />
              <span className="inline-flex h-[var(--control-h)] min-h-11 sm:min-h-0 pointer-coarse:min-h-11 items-center border-y border-[var(--color-border-control)] bg-[var(--color-bg-secondary)] px-3 text-base sm:text-sm text-[var(--color-text-tertiary)] shrink-0 select-none">
                @
              </span>
              <Select
                aria-label="User principal name domain"
                value={upnSuffix}
                onChange={(e) => {
                  setUpnSuffix(e.target.value);
                  setUpnDirty(true);
                }}
                containerClassName="flex-1 min-w-0"
                className="rounded-l-none border-l-0"
                disabled={disabled}
              >
                {availableSuffixes.map((sfx) => (
                  <option key={sfx} value={sfx}>
                    {sfx}
                  </option>
                ))}
              </Select>
            </div>
            {errors.userPrincipalName && (
              <p id={upnErrorId} className="mt-1.5 text-sm text-[var(--color-tint-error-text)]">
                {errors.userPrincipalName}
              </p>
            )}
          </div>
        </div>
      </section>

      {isNew && setPassword && setConfirmPassword && (
        <section aria-label="Initial password" className="mt-4 space-y-4">
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
            <Input
              label="Initial password"
              type={isGenerated ? 'text' : 'password'}
              className={isGenerated ? 'font-mono' : undefined}
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter initial password…"
              disabled={disabled}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              error={errors.password}
            />
            {!isGenerated && (
              <Input
                label="Confirm password"
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={disabled}
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                error={errors.confirmPassword}
              />
            )}
          </div>
          {onGeneratePassword && (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={onGeneratePassword}
                disabled={disabled}
                leftIcon={<RefreshCw className="h-4 w-4" />}
              >
                {isGenerated ? 'Generate again' : 'Generate password'}
              </Button>
              {isGenerated && (
                <p className="text-sm text-[var(--color-text-secondary)]">
                  You can copy it once the user is created.
                </p>
              )}
            </div>
          )}
          {password && !isGenerated && <PolicyPasswordRequirements password={password} />}
        </section>
      )}

      <section aria-label="Mail" className="mt-4 space-y-4">
        <Input
          label="Email"
          type="email"
          value={formData.mail || ''}
          onChange={(e) => handleChange('mail', e.target.value)}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="email"
          disabled={disabled}
          error={errors.mail}
        />
        {onProxyAddressesChange && (
          <ProxyAddressesEditor
            proxyAddresses={proxyAddresses}
            primaryEmail={formData.mail || ''}
            onChange={onProxyAddressesChange}
            disabled={disabled}
          />
        )}
      </section>

      <div className="mt-6 border-b border-[var(--color-border-primary)]">
      <MoreFields
        title="Organization"
        summary={[formData.title, formData.department, formData.company]}
        hasError={has('title', 'department', 'company', 'manager')}
      >
          <Input
            label="Job title"
            value={formData.title || ''}
            onChange={(e) => handleChange('title', e.target.value)}
            autoComplete="organization-title"
            disabled={disabled}
            error={errors.title}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Department"
              value={formData.department || ''}
              onChange={(e) => handleChange('department', e.target.value)}
              autoComplete="organization"
              disabled={disabled}
              error={errors.department}
            />
            <Input
              label="Company"
              value={formData.company || ''}
              onChange={(e) => handleChange('company', e.target.value)}
              autoComplete="organization"
              disabled={disabled}
              error={errors.company}
            />
          </div>
          <EntityCombobox
            id="manager-combobox"
            label="Manager"
            value={formData.manager || ''}
            onChange={(dn) => handleChange('manager', dn)}
            searchEndpoint="/api/users"
            placeholder="Search for a manager…"
            clearAriaLabel="Clear manager"
            disabled={disabled}
            error={errors.manager}
          />
      </MoreFields>

      <MoreFields
        title="Contact and location"
        summary={[formData.telephoneNumber || formData.mobile, formData.l, formData.co]}
        hasError={has('telephoneNumber', 'mobile', 'streetAddress', 'l', 'st', 'postalCode', 'co')}
      >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Phone"
              type="tel"
              value={formData.telephoneNumber || ''}
              onChange={(e) => handleChange('telephoneNumber', e.target.value)}
              disabled={disabled}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              error={errors.telephoneNumber}
            />
            <Input
              label="Mobile"
              type="tel"
              value={formData.mobile || ''}
              onChange={(e) => handleChange('mobile', e.target.value)}
              disabled={disabled}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              error={errors.mobile}
            />
          </div>
          <Input
            label="Street address"
            value={formData.streetAddress || ''}
            onChange={(e) => handleChange('streetAddress', e.target.value)}
            autoComplete="street-address"
            disabled={disabled}
            error={errors.streetAddress}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="City"
              value={formData.l || ''}
              onChange={(e) => handleChange('l', e.target.value)}
              autoComplete="address-level2"
              disabled={disabled}
              error={errors.l}
            />
            <Input
              label="State/Province"
              value={formData.st || ''}
              onChange={(e) => handleChange('st', e.target.value)}
              autoComplete="address-level1"
              disabled={disabled}
              error={errors.st}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Postal code"
              value={formData.postalCode || ''}
              onChange={(e) => handleChange('postalCode', e.target.value)}
              autoComplete="postal-code"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              disabled={disabled}
              error={errors.postalCode}
            />
            <Input
              label="Country"
              value={formData.co || ''}
              onChange={(e) => handleChange('co', e.target.value)}
              autoComplete="country"
              disabled={disabled}
              error={errors.co}
            />
          </div>
      </MoreFields>
      </div>
    </div>
  );
}
