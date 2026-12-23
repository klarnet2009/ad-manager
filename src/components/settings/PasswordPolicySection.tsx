'use client';

import LoadFailure from '@/components/layout/LoadFailure';
import { usePermissions } from '@/lib/hooks/use-permissions';
import { errorMessage, useDomainPasswordPolicy, usePasswordRules, type PasswordRules } from '@/lib/query';
import { Fact, FactList } from './FactList';
import PasswordRulesForm, { CHARACTERS } from './PasswordRulesForm';
import { SettingsGroup, SettingsSection } from './SettingsSection';

const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;

/** What a password has to be: what the domain asks for, and what AD Manager adds. */
export default function PasswordPolicySection() {
  const { isAdmin } = usePermissions();
  const domain = useDomainPasswordPolicy();
  const rules = usePasswordRules();
  const { data: policy, isPending } = domain;

  return (
    <SettingsSection title="Password policy" description="Every password that is set here has to meet both.">
      <SettingsGroup title="Domain policy" description="The default policy of the domain. It is changed in Active Directory.">
        {domain.error ? (
          <LoadFailure text="The domain policy could not be read" detail={errorMessage(domain.error)} onRetry={() => void domain.refetch()} />
        ) : (
          <FactList>
            <Fact label="Minimum length" isLoading={isPending}>{policy && `${policy.minLength} characters`}</Fact>
            <Fact label="Expires after" isLoading={isPending}>{policy && (policy.maxAgeDays === null ? 'Never' : days(policy.maxAgeDays))}</Fact>
            <Fact label="Can be changed after" isLoading={isPending}>{policy && (policy.minAgeDays > 0 ? days(policy.minAgeDays) : 'At once')}</Fact>
            <Fact label="Not one of the last" isLoading={isPending}>{policy && (policy.historyLength > 0 ? `${policy.historyLength} passwords` : 'No history')}</Fact>
          </FactList>
        )}
      </SettingsGroup>

      <SettingsGroup title="Rules in AD Manager" description="Checked for new users and password resets in AD Manager, before the domain checks them.">
        {rules.error && !rules.data ? (
          <LoadFailure text="The rules could not be loaded" detail={errorMessage(rules.error)} onRetry={() => void rules.refetch()} />
        ) : isAdmin && rules.data ? (
          <PasswordRulesForm saved={rules.data} />
        ) : (
          <FactList>
            <Fact label="Length" isLoading={rules.isPending}>{rules.data && `${rules.data.minLength} to ${rules.data.maxLength} characters`}</Fact>
            <Fact label="Must contain" isLoading={rules.isPending}>{rules.data && requiredCharacters(rules.data)}</Fact>
          </FactList>
        )}
      </SettingsGroup>
    </SettingsSection>
  );
}

function requiredCharacters(rules: PasswordRules): string {
  const names = CHARACTERS.filter(({ field }) => rules[field]).map(({ label }) => label.toLowerCase());
  const text = names.length > 0 ? names.join(', ') : 'nothing in particular';
  return text.charAt(0).toUpperCase() + text.slice(1);
}
