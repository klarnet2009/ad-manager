'use client';

import { useCallback, useMemo, useState } from 'react';
import { USER_TEXT_FIELDS, type UserChanges, type UserTextField } from '@/lib/query';
import type { UserRow } from '@/lib/types/dto';
import { endOfAccountDay, lastAccountDay } from '@/lib/utils/account-status';
import { isSameDn } from '@/lib/utils/dn-scope';
import { FIELD_LIMITS } from '@/lib/utils/field-limits';
import { addAlias, addressOf, aliasError, followMail, isAddress, isEmail, isMailAlias, isPrimary, makePrimary, type AliasChange } from './aliases';

/** One rules out the other: AD does not ask for a change of a password that never expires. */
type AccountFlag = 'mustChangePassword' | 'passwordNeverExpires';

/** Only what the person touched. Everything else comes from the account, also after it is read again. */
interface Draft {
  text: Partial<Record<UserTextField, string>>;
  aliases?: string[];
  /** Every alias but the typed mail address was removed, so that address is the primary one although `aliases` has none. */
  mailIsPrimary?: boolean;
  /** Typed into "Add an alias" and not added yet. It is saved too. */
  newAlias: string;
  /** Last day of the account as a date field holds it, '' for never. */
  lastDay?: string;
  mustChangePassword?: boolean;
  passwordNeverExpires?: boolean;
  /** The option that went off because the other one was ticked, and what the draft had for it. */
  forcedOff?: { flag: AccountFlag; was?: boolean };
  addGroups: { dn: string; name: string }[];
  removeGroups: string[];
}

const UNTOUCHED: Draft = { text: {}, newAlias: '', addGroups: [], removeGroups: [] };

export type DraftErrors = Partial<Record<UserTextField | 'newAlias' | 'lastDay', string>>;

/** The mail address that was typed, when it is one that can be saved. */
function typedMail(user: UserRow, draft: Draft): string | undefined {
  const mail = draft.text.mail?.trim();
  // An untouched account whose two addresses differ stays as it is.
  return mail && isEmail(mail) && (mail !== user.mail.trim() || draft.aliases) ? mail : undefined;
}

/** The aliases as they will be saved, without the one that is still being typed. */
export function draftAliases(user: UserRow, draft: Draft): string[] {
  const aliases = draft.aliases ?? user.proxyAddresses;
  const mail = typedMail(user, draft);
  if (!mail) return aliases;
  return draft.mailIsPrimary && !aliases.some(isPrimary) ? [...aliases, `SMTP:${mail}`] : followMail(aliases, mail);
}

/**
 * Takes over a change of the list that `draftAliases` shows. An address that is there only because it stands in the
 * mail field is not kept in the draft: it goes again when that field changes.
 */
export function changeAliases(user: UserRow, draft: Draft, { addresses, mail }: AliasChange): Partial<Draft> {
  const before = draft.aliases ?? user.proxyAddresses;
  const typed = typedMail(user, draft);
  const isTyped = (entry: string) => !!typed && isAddress(entry, typed);
  const withMail = (next: string) => ({ text: { ...draft.text, mail: next } });
  // The first alias would become the mail address, but a typed one counts more, and `draftAliases` lists it.
  if (typed && mail !== undefined && !before.some(isMailAlias)) return { aliases: addresses };
  if (before.some(isTyped) || !draftAliases(user, draft).some(isTyped)) {
    return { aliases: addresses, ...(mail !== undefined && withMail(mail)) };
  }
  const primary = before.find(isPrimary);
  // The typed address itself was removed.
  if (!addresses.some(isTyped)) {
    if (draft.aliases) return withMail(primary ? addressOf(primary) : '');
    // Nothing else changed, so the account keeps the address that it has, also when that is not the primary one.
    const text = { ...draft.text };
    delete text.mail;
    return { text };
  }

  const kept = addresses.filter((entry) => !isTyped(entry));
  if (mail !== undefined) return { aliases: kept, ...withMail(mail) };
  // The typed address had the primary mark, which goes back to the former one.
  const heir = kept.find((entry) => primary && isAddress(entry, addressOf(primary))) ?? kept.find((entry) => entry.startsWith('smtp:'));
  return heir ? { aliases: makePrimary(kept, heir).addresses } : { aliases: kept, mailIsPrimary: true };
}

/** What the change of the mail address does to the aliases, for a line under its field. */
export function mailHint(user: UserRow, draft: Draft): string | undefined {
  const aliases = draftAliases(user, draft);
  const primary = aliases.find(isPrimary);
  if (draft.text.mail?.trim() === '' && user.mail && primary) return `${addressOf(primary)} stays the primary alias`;
  return aliases === (draft.aliases ?? user.proxyAddresses) ? undefined : 'It also becomes the primary alias';
}

export function draftChanges(user: UserRow, draft: Draft): UserChanges {
  const changes: UserChanges = {};
  for (const field of USER_TEXT_FIELDS) {
    const next = draft.text[field]?.trim();
    if (next !== undefined && next !== user[field].trim()) changes[field] = next;
  }
  let aliases = draftAliases(user, draft);
  const newAlias = draft.newAlias.trim();
  if (newAlias) {
    const added = addAlias(aliases, newAlias);
    aliases = added.addresses;
    // An address that was typed into the field of its own counts more.
    const mail = typedMail(user, draft);
    if (mail) aliases = followMail(aliases, mail);
    else if (added.mail !== undefined && added.mail !== user.mail) changes.mail = added.mail;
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
  const changes = draftChanges(user, draft);
  const { displayName, userPrincipalName, mail } = changes;
  if (displayName === '') errors.displayName = 'Enter a display name';
  if (userPrincipalName) {
    const [prefix, suffix, ...rest] = userPrincipalName.split('@');
    const known = [...new Set([...(domains ?? []), user.userPrincipalName.split('@')[1]].filter(Boolean).map((domain) => domain.toLowerCase()))];
    if (!prefix || !suffix || rest.length > 0 || /\s/.test(userPrincipalName)) {
      errors.userPrincipalName = `Enter it as name@${known[0] ?? 'domain'}`;
    } else if (domains && !known.includes(suffix.toLowerCase())) {
      errors.userPrincipalName = `This domain has no @${suffix}. Use @${known.join(' or @')}`;
    }
  }
  if (mail && !isEmail(mail)) errors.mail = 'Enter a full address, such as jane@example.com';
  const newAlias = draft.newAlias.trim();
  const problem = newAlias && aliasError(draftAliases(user, draft), newAlias);
  if (problem) errors.newAlias = problem;
  if (draft.lastDay && !(draft.lastDay >= '1970-01-02' && draft.lastDay < '2999-12-31')) errors.lastDay = 'Enter a date between 1970 and 2999';
  for (const field of USER_TEXT_FIELDS) {
    const limit = field === 'manager' ? Infinity : FIELD_LIMITS[field];
    if ((changes[field]?.length ?? 0) > limit) errors[field] = `At most ${limit.toLocaleString('en')} characters`;
  }
  return errors;
}

/** Ticks or unticks one of the two options. What a tick switched off comes back when it is taken away again. */
function setFlag(user: UserRow, draft: Draft, flag: AccountFlag, on: boolean): Partial<Draft> {
  const other: AccountFlag = flag === 'mustChangePassword' ? 'passwordNeverExpires' : 'mustChangePassword';
  if (on) {
    const isOtherOn = draft[other] ?? user[other];
    return { [flag]: true, ...(isOtherOn && { [other]: false, forcedOff: { flag: other, was: draft[other] } }) };
  }
  return { [flag]: false, ...(draft.forcedOff?.flag === other && { [other]: draft.forcedOff.was, forcedOff: undefined }) };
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
      setFlag: (flag: AccountFlag, on: boolean) => user && change((now) => setFlag(user, now, flag, on)),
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
