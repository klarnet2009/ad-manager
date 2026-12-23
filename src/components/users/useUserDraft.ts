'use client';

import { useCallback, useMemo, useState } from 'react';
import { USER_TEXT_FIELDS, type UserChanges, type UserTextField } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { endOfAccountDay, lastAccountDay } from '@/lib/utils/account-status';
import { isSameDn } from '@/lib/utils/dn-scope';
import { addAlias, aliasError, isEmail } from './aliases';

/** Only what the person touched. Everything else comes from the account, also after it is read again. */
interface Draft {
  text: Partial<Record<UserTextField, string>>;
  aliases?: string[];
  /** Typed into "Add an alias" and not added yet. It is saved too. */
  newAlias: string;
  /** Last day of the account as a date field holds it, '' for never. */
  lastDay?: string;
  mustChangePassword?: boolean;
  passwordNeverExpires?: boolean;
  addGroups: { dn: string; name: string }[];
  removeGroups: string[];
}

const UNTOUCHED: Draft = { text: {}, newAlias: '', addGroups: [], removeGroups: [] };

export type DraftErrors = Partial<Record<'displayName' | 'userPrincipalName' | 'mail' | 'newAlias' | 'lastDay', string>>;

export function draftChanges(user: UserRow, draft: Draft): UserChanges {
  const changes: UserChanges = {};
  for (const field of USER_TEXT_FIELDS) {
    const next = draft.text[field]?.trim();
    if (next !== undefined && next !== user[field].trim()) changes[field] = next;
  }
  let aliases = draft.aliases ?? user.proxyAddresses;
  const newAlias = draft.newAlias.trim();
  if (newAlias) {
    const added = addAlias(aliases, newAlias);
    aliases = added.addresses;
    if (added.mail !== undefined && added.mail !== user.mail) changes.mail = added.mail;
  }
  if (JSON.stringify(aliases) !== JSON.stringify(user.proxyAddresses)) changes.proxyAddresses = aliases;
  if (draft.lastDay !== undefined && draft.lastDay !== lastAccountDay(user.accountExpires)) {
    changes.accountExpiresAt = endOfAccountDay(draft.lastDay);
  }
  for (const flag of ['mustChangePassword', 'passwordNeverExpires'] as const) {
    if (draft[flag] !== undefined && draft[flag] !== user[flag]) changes[flag] = draft[flag];
  }
  if (draft.addGroups.length > 0) changes.addGroups = draft.addGroups.map((group) => group.dn);
  if (draft.removeGroups.length > 0) changes.removeGroups = draft.removeGroups;
  return changes;
}

/** `domains`: what a user principal name may end with, or undefined while that is unknown. */
export function draftErrors(user: UserRow, draft: Draft, domains?: string[]): DraftErrors {
  const errors: DraftErrors = {};
  const { displayName, userPrincipalName, mail } = draftChanges(user, draft);
  if (displayName === '') errors.displayName = 'Enter a display name';
  if (userPrincipalName) {
    const [prefix, suffix, ...rest] = userPrincipalName.split('@');
    const known = [...(domains ?? []), user.userPrincipalName.split('@')[1]].filter(Boolean).map((domain) => domain.toLowerCase());
    if (!prefix || !suffix || rest.length > 0 || /\s/.test(userPrincipalName)) {
      errors.userPrincipalName = `Enter it as name@${known[0] ?? 'domain'}`;
    } else if (domains && !known.includes(suffix.toLowerCase())) {
      errors.userPrincipalName = `This domain has no @${suffix}. Use @${known.join(' or @')}`;
    }
  }
  if (mail && !isEmail(mail)) errors.mail = 'Enter a full address, such as jane@example.com';
  const newAlias = draft.newAlias.trim();
  const problem = newAlias && aliasError(draft.aliases ?? user.proxyAddresses, newAlias);
  if (problem) errors.newAlias = problem;
  if (draft.lastDay && !(draft.lastDay >= '1970-01-02' && draft.lastDay < '2999-12-31')) errors.lastDay = 'Enter a year before 2999';
  return errors;
}

/**
 * The unsaved changes of one account. They stay while the account is read again
 * in the background, and are gone with the next account.
 */
export function useUserDraft(user: UserRow | undefined, domains?: string[]) {
  const owner = user?.samAccountName ?? '';
  const [state, setState] = useState({ owner, draft: UNTOUCHED });
  const draft = state.owner === owner ? state.draft : UNTOUCHED;

  const change = useCallback(
    (next: (draft: Draft) => Partial<Draft>) =>
      setState((now) => {
        const current = now.owner === owner ? now.draft : UNTOUCHED;
        return { owner, draft: { ...current, ...next(current) } };
      }),
    [owner]
  );
  const clear = useCallback(() => setState({ owner, draft: UNTOUCHED }), [owner]);

  return useMemo(() => {
    const changes = user ? draftChanges(user, draft) : {};
    const { addGroups = [], removeGroups = [], ...fields } = changes;
    return {
      draft,
      changes,
      count: Object.keys(fields).length + addGroups.length + removeGroups.length,
      errors: user ? draftErrors(user, draft, domains) : {},
      change,
      clear,
      setText: (field: UserTextField, value: string) => change((now) => ({ text: { ...now.text, [field]: value } })),
      addGroup: (group: { dn: string; name: string }) =>
        change((now) =>
          now.removeGroups.some((dn) => isSameDn(dn, group.dn))
            ? { removeGroups: now.removeGroups.filter((dn) => !isSameDn(dn, group.dn)) }
            : { addGroups: [...now.addGroups.filter(({ dn }) => !isSameDn(dn, group.dn)), group] }
        ),
      removeGroup: (dn: string) =>
        change((now) =>
          now.addGroups.some((group) => isSameDn(group.dn, dn))
            ? { addGroups: now.addGroups.filter((group) => !isSameDn(group.dn, dn)) }
            : { removeGroups: [...now.removeGroups, dn] }
        ),
    };
  }, [user, draft, domains, change, clear]);
}

export type UserDraft = ReturnType<typeof useUserDraft>;
