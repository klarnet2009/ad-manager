import type { User } from './UserEditModal';

export type UserSavePayload = Partial<User> & {
  addGroups?: string[];
  removeGroups?: string[];
};

const TEXT_FIELDS = [
  'displayName',
  'givenName',
  'sn',
  'mail',
  'department',
  'title',
  'company',
  'manager',
  'telephoneNumber',
  'mobile',
  'streetAddress',
  'l',
  'st',
  'postalCode',
  'co',
] as const;

const FLAG_FIELDS = ['enabled', 'passwordNeverExpires', 'mustChangePassword'] as const;

/** Only what the person changed. An empty string means "clear the attribute". */
export function userChanges(original: User, current: User): UserSavePayload {
  const changes: UserSavePayload = {};
  for (const key of TEXT_FIELDS) {
    const next = (current[key] ?? '').trim();
    if (next !== (original[key] ?? '').trim()) changes[key] = next;
  }
  for (const key of FLAG_FIELDS) {
    const next = current[key] ?? false;
    if (next !== (original[key] ?? false)) changes[key] = next;
  }
  if (JSON.stringify(current.proxyAddresses ?? []) !== JSON.stringify(original.proxyAddresses ?? [])) {
    changes.proxyAddresses = current.proxyAddresses ?? [];
  }
  return changes;
}
