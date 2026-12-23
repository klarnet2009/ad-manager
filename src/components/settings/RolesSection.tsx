'use client';

import { Check, Minus } from 'lucide-react';
import LoadFailure from '@/components/layout/LoadFailure';
import { Alert } from '@/components/ui';
import { RolePermissions } from '@/lib/config/app.config';
import { usePermissions, type Permission } from '@/lib/hooks/use-permissions';
import { errorMessage, useServerConfig } from '@/lib/query';
import { rdnValue } from '@/lib/utils/dn-helpers';
import { isSameDn, parseDn } from '@/lib/utils/dn-scope';
import { Fact, FactList } from './FactList';
import { SettingsGroup, SettingsSection } from './SettingsSection';

const ROLES = [
  { role: 'admin', label: 'Administrator' },
  { role: 'operator', label: 'Operator' },
  { role: 'read_only', label: 'Read-only' },
] as const;

const TASKS: { label: string; needs: Permission }[] = [
  { label: 'Create and edit users', needs: 'canEditUsers' },
  { label: 'Reset passwords and unlock accounts', needs: 'canResetPasswords' },
  { label: 'Enable and disable users', needs: 'canEnableDisableUsers' },
  { label: 'Delete users', needs: 'canDeleteUsers' },
  { label: 'Create and edit groups', needs: 'canEditGroups' },
  { label: 'Change group members', needs: 'canManageSecurityGroups' },
  { label: 'Delete groups', needs: 'canDeleteGroups' },
  { label: 'Manage computers', needs: 'canManageComputers' },
  { label: 'Manage organizational units', needs: 'canManageOUs' },
  { label: 'Change Group Policies', needs: 'canManageGroupPolicies' },
  { label: 'Read the audit log', needs: 'canViewAuditLogs' },
  { label: 'Export lists', needs: 'canExport' },
];

/** Who gets which role, as the server is configured, and what each role may do. */
export default function RolesSection() {
  const { isAdmin } = usePermissions();
  return (
    <SettingsSection title="Roles" description="The role comes from group membership in Active Directory, at every sign-in. Only direct members count.">
      {isAdmin && <RoleGroups />}
      <SettingsGroup title="What each role can do" description="Everybody who may sign in can read the directory. Tier-0 accounts and groups can be changed only by administrators.">
        <table className="relative w-full border-t border-[var(--color-border-primary)] text-sm">
          <thead>
            <tr className="h-8 border-b border-[var(--color-border-primary)] text-xs text-[var(--color-text-tertiary)]">
              <th scope="col" className="text-start font-medium">Task</th>
              {ROLES.map(({ role, label }) => <th key={role} scope="col" className="w-20 text-center font-medium sm:w-28">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {TASKS.map(({ label, needs }) => (
              <tr key={needs} className="h-9 border-b border-[var(--color-border-subtle)]">
                <th scope="row" className="py-2 pe-2 text-start font-normal text-pretty text-[var(--color-text-primary)]">{label}</th>
                {ROLES.map(({ role }) => {
                  const isAllowed = RolePermissions[role][needs];
                  const Icon = isAllowed ? Check : Minus;
                  return (
                    <td key={role}>
                      <Icon className={`mx-auto size-4 ${isAllowed ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-tertiary)] opacity-50'}`} aria-hidden="true" />
                      <span className="sr-only">{isAllowed ? 'Yes' : 'No'}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </SettingsGroup>
    </SettingsSection>
  );
}

function RoleGroups() {
  const { data, error, isPending, refetch } = useServerConfig();
  if (error) return <LoadFailure text="The groups could not be loaded" detail={errorMessage(error)} onRetry={() => void refetch()} />;
  const groups = data?.roleGroups;
  const shutOut = groups ? groups.operator.filter((group) => isCertainlyMissing(group, groups.signIn)) : [];

  return (
    <SettingsGroup title="Groups" description="Set on the server with ALLOWED_LOGIN_GROUPS, ADMIN_GROUPS and OPERATOR_GROUPS, by SID or full DN. The server reads them when it starts. With Docker: docker compose up -d.">
      <FactList>
        <Fact label="May sign in" isLoading={isPending}><Groups names={groups?.signIn} /></Fact>
        <Fact label="Administrator" isLoading={isPending}><Groups names={groups?.admin} /></Fact>
        <Fact label="Operator" isLoading={isPending}><Groups names={groups?.operator} /></Fact>
        <Fact label="Read-only">Everybody else who may sign in</Fact>
      </FactList>
      {shutOut.length > 0 && (
        <Alert
          variant="warning"
          className="mt-3"
          title="An operator group alone does not let its members sign in"
          description={`${shutOut.map(groupName).join(' and ')} ${shutOut.length === 1 ? 'is' : 'are'} not in ALLOWED_LOGIN_GROUPS. Add ${shutOut.length === 1 ? 'it' : 'them'} there, or their members are refused unless they are in another group that may sign in.`}
        />
      )}
    </SettingsGroup>
  );
}

const formOf = (group: string) => (/^S-1-/i.test(group) ? 'sid' : parseDn(group) ? 'dn' : 'name');

/** One group can be written as a name, a SID or a DN. Only entries of the same form can be told apart here. */
function isCertainlyMissing(group: string, list: string[]): boolean {
  const form = formOf(group);
  return list.every((other) => formOf(other) === form && !(form === 'dn' ? isSameDn(other, group) : other.toLowerCase() === group.toLowerCase()));
}

/** A DN reads as the name of the group. */
const groupName = (group: string) => (/^CN=/i.test(group) ? rdnValue(group) : group);

function Groups({ names }: { names: string[] | undefined }) {
  if (!names) return '—';
  return (
    <ul className="space-y-1">
      {names.map((group) => (
        <li key={group}>
          <span className={/^S-1-/i.test(group) ? 'font-mono text-xs' : undefined}>{groupName(group)}</span>
          {groupName(group) !== group && <span className="block font-mono text-xs break-all text-[var(--color-text-tertiary)]">{group}</span>}
        </li>
      ))}
    </ul>
  );
}
