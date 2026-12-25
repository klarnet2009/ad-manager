/** Plain-language text for audit events, shared by the dashboard and the audit log. */

import { containerPath } from '@/lib/query/ou-tree';
import { parentDn, rdnValue } from '@/lib/utils/dn-helpers';

const NOUNS: Record<string, string> = {
  user: 'user',
  group: 'group',
  computer: 'computer',
  ou: 'OU',
  gpo: 'GPO',
  // The directory scan reports every other object class as "system".
  system: 'object',
  object: 'object',
};

const VERBS: Record<string, { past: string; base: string }> = {
  created: { past: 'created', base: 'create' },
  modified: { past: 'changed', base: 'change' },
  deleted: { past: 'deleted', base: 'delete' },
  enabled: { past: 'enabled', base: 'enable' },
  disabled: { past: 'disabled', base: 'disable' },
  unlocked: { past: 'unlocked', base: 'unlock' },
  moved: { past: 'moved', base: 'move' },
  linked: { past: 'linked', base: 'link' },
  unlinked: { past: 'unlinked', base: 'unlink' },
};

const LABELS: Record<string, string> = {
  login: 'Signed in',
  login_success: 'Signed in',
  logout: 'Signed out',
  login_failed: 'Sign-in failed',
  account_locked: 'Sign-in blocked',
  session_invalid: 'Session refused',
  user_password_reset: 'Password reset',
  user_password_changed: 'Password set',
  group_member_added: 'Member added',
  group_member_removed: 'Member removed',
  bulk_operation: 'Bulk operation',
  export: 'Export',
  import: 'Import',
  groups_cloned: 'Groups copied',
  gpo_link_modified: 'GPO link changed',
  settings_modified: 'Settings changed',
  // From the Security log of a domain controller.
  password_reset: 'Password reset',
  password_change_attempt: 'Password change tried',
};

/** AD does not record the author of a change that was read from the directory. */
export const UNATTRIBUTED_ACTOR = 'Active Directory';

const NO_PERSON = new Set([UNATTRIBUTED_ACTOR, 'Unknown', 'SYSTEM', 'System', '']);

function splitAction(action: string) {
  const [, noun, verb] = /^([a-z]+)_([a-z]+)$/.exec(action) ?? [];
  return NOUNS[noun] && VERBS[verb] ? { noun: NOUNS[noun], verb: VERBS[verb] } : null;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function actionLabel(action: string): string {
  if (LABELS[action]) return LABELS[action];
  const parts = splitAction(action);
  return capitalize(parts ? `${parts.noun} ${parts.verb.past}` : action.replace(/_/g, ' '));
}

interface Related {
  dn: string;
  name: string;
}

export interface AuditEventText {
  action: string;
  objectType: string;
  objectName: string;
  performedBy: string;
  failed: boolean;
  /** Of the whole event, where it is known. They make the sentence exact. */
  objectDn?: string;
  details?: string;
  group?: Related;
  member?: Related;
  newDn?: string;
  linkedTo?: Related;
  copiedFrom?: Related;
}

/** Text, or the name of a person or an object, which the page sets in stronger type. */
export type SentencePart = string | { name: string };

/** "a.admin (Anna Admin)" is how the log names a person. */
export function splitPerson(person: string): { logonName: string; name: string } {
  const [, logonName, name] = /^(\S+) \((.+)\)$/.exec(person) ?? [];
  return logonName ? { logonName, name } : { logonName: person, name: person };
}

/** True when the log knows who it was. */
export const isPerson = (performedBy: string): boolean => !NO_PERSON.has(performedBy);

/** The log knows a policy only by its ID when the change failed before its name was read. */
export const isUnknownPolicy = ({ objectType, objectName }: Pick<AuditEventText, 'objectType' | 'objectName'>): boolean =>
  objectType === 'gpo' && /^\{?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\}?$/i.test(objectName);

/** "account outside AD (fp 3f2a91c04b7e)": what was typed is not stored, because it may be a password. */
const UNKNOWN_ACCOUNT = /^account outside AD(?: \(fp (\w+)\))?$/;
export const accountFingerprint = (objectName: string): string | undefined => UNKNOWN_ACCOUNT.exec(objectName)?.[1];

const place = (dn: string): SentencePart => ({ name: containerPath(parentDn(dn)) });

/** What `actor` did, or a sentence of its own when nobody is known to have done it. */
function sentenceParts(event: AuditEventText, actor: string | null): SentencePart[] {
  const { action, objectType, failed, group, member, newDn, linkedTo, copiedFrom } = event;
  const object: SentencePart = UNKNOWN_ACCOUNT.test(event.objectName) ? 'an unknown account' : { name: event.objectName || 'an unnamed object' };
  /** "GPO Base", or that nobody knows which. */
  const withNoun = (noun: string): SentencePart[] => (isUnknownPolicy(event) ? ['an unknown policy'] : [`${noun} `, object]);

  if (action === 'login_failed') return ['Sign-in failed for ', object];
  if (action === 'account_locked') return ['Sign-in blocked for ', object, ' after repeated failures'];
  if (action === 'session_invalid') return ['An ended session of ', object, ' was refused'];

  const parts = splitAction(action);
  if (!actor) {
    if (!parts) return [`${actionLabel(action)}: `, object, failed ? ' (failed)' : ''];
    const [first, ...rest] = withNoun(parts.noun);
    return [capitalize(first as string), ...rest, ` ${failed ? 'could not be' : 'was'} ${parts.verb.past}`];
  }

  const act = (past: string, base: string, ...rest: SentencePart[]) => [`${failed ? `could not ${base}` : past} `, ...rest];
  const ofUser = objectType === 'user';
  // A passkey has no action of its own in the log.
  const passkey = action === 'user_modified' && /^Passkey (registered|renamed|deleted)/.exec(event.details ?? '')?.[1];
  if (passkey) return [`${passkey} a passkey`];

  switch (action) {
    case 'login':
    case 'login_success':
      return ['signed in'];
    case 'logout':
      return ['signed out'];
    case 'user_password_reset':
      return act('reset', 'reset', 'the password of ', object);
    case 'user_password_changed':
      return act('set', 'set', 'a new password for ', object);
    case 'group_member_added':
      if (group && member) return act('added', 'add', member, ' to ', group);
      return ofUser ? act('added', 'add', object, ' to a group') : act('added', 'add', 'a member to ', object);
    case 'group_member_removed':
      if (group && member) return act('removed', 'remove', member, ' from ', group);
      return ofUser ? act('removed', 'remove', object, ' from a group') : act('removed', 'remove', 'a member from ', object);
    case 'groups_cloned':
      return act('copied', 'copy', 'group memberships ', ...(copiedFrom ? ['from ', copiedFrom, ' '] : []), 'to ', object);
    case 'gpo_linked':
      return act('linked', 'link', ...withNoun('GPO'), ...(linkedTo ? [' to ', linkedTo] : []));
    case 'gpo_unlinked':
      return act('unlinked', 'unlink', ...withNoun('GPO'), ...(linkedTo ? [' from ', linkedTo] : []));
    case 'gpo_link_modified':
      return linkedTo
        ? act('changed', 'change', 'the link of ', ...withNoun('GPO'), ' to ', linkedTo)
        : act('changed', 'change', 'a link of ', ...withNoun('GPO'));
    case 'export':
      return act('exported', 'export', event.objectDn ? 'the members of ' : 'a list of ', object);
    case 'settings_modified':
      return act('changed', 'change', object);
    case 'ou_modified':
      if (newDn) return act('renamed', 'rename', 'OU ', object, ' to ', { name: rdnValue(newDn) });
      break;
    case 'object_moved':
    case 'ou_moved':
    case 'computer_modified':
      if (newDn) return act('moved', 'move', parts && action !== 'object_moved' ? `${parts.noun} ` : '', object, ' to ', place(newDn));
      if (action === 'object_moved') return act('moved', 'move', object);
      break;
  }
  if (parts) return act(parts.verb.past, parts.verb.base, ...withNoun(parts.noun));
  return [`${failed ? 'could not complete' : 'completed'} "${actionLabel(action)}" for `, object];
}

/** `actor` is null when nobody is known to have done it; the text is then a sentence of its own. */
export function describeEvent(event: AuditEventText): { actor: string | null; text: string; parts: SentencePart[] } {
  const isNamed = isPerson(event.performedBy) && !['login_failed', 'account_locked', 'session_invalid'].includes(event.action);
  const actor = isNamed ? event.performedBy : null;
  const parts = sentenceParts(event, actor).filter((part) => part !== '');
  return { actor, parts, text: parts.map((part) => (typeof part === 'string' ? part : part.name)).join('') };
}
