/** Plain-language text for audit events, shared by the dashboard and the audit log. */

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
  account_locked: 'Sign-in locked',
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

export interface AuditEventText {
  action: string;
  objectType: string;
  objectName: string;
  performedBy: string;
  failed: boolean;
}

/** `actor` is null when nobody is known to have done it; `text` is then a sentence of its own. */
export function describeEvent(event: AuditEventText): { actor: string | null; text: string } {
  const { action, objectType, performedBy, failed } = event;
  // The log names an unknown account "account outside AD (fp …)".
  const name = (event.objectName || 'an unnamed object').replace(/^account outside/, 'an account outside');

  if (action === 'login_failed') return { actor: null, text: `Sign-in failed for ${name}` };
  if (action === 'account_locked') {
    return { actor: null, text: `Sign-in locked for ${name} after repeated failures` };
  }
  if (action === 'session_invalid') return { actor: null, text: `An ended session of ${name} was refused` };

  const actor = NO_PERSON.has(performedBy) ? null : performedBy;
  const parts = splitAction(action);
  if (!actor) {
    if (!parts) return { actor, text: `${actionLabel(action)}: ${name}${failed ? ' (failed)' : ''}` };
    const outcome = failed ? 'could not be' : 'was';
    return { actor, text: capitalize(`${parts.noun} ${name} ${outcome} ${parts.verb.past}`) };
  }

  const act = (past: string, base: string, rest: string) => `${failed ? `could not ${base}` : past} ${rest}`;
  const ofUser = objectType === 'user';
  let text: string;
  switch (action) {
    case 'login':
    case 'login_success':
      text = 'signed in';
      break;
    case 'logout':
      text = 'signed out';
      break;
    case 'user_password_reset':
      text = act('reset', 'reset', `the password of ${name}`);
      break;
    case 'user_password_changed':
      text = act('set', 'set', `a new password for ${name}`);
      break;
    case 'group_member_added':
      text = act('added', 'add', ofUser ? `${name} to a group` : `a member to ${name}`);
      break;
    case 'group_member_removed':
      text = act('removed', 'remove', ofUser ? `${name} from a group` : `a member from ${name}`);
      break;
    case 'groups_cloned':
      text = act('copied', 'copy', `group memberships to ${name}`);
      break;
    case 'gpo_link_modified':
      text = act('changed', 'change', `a link of GPO ${name}`);
      break;
    case 'object_moved':
      text = act('moved', 'move', name);
      break;
    default:
      text = parts
        ? act(parts.verb.past, parts.verb.base, `${parts.noun} ${name}`)
        : `${failed ? 'could not complete' : 'completed'} "${actionLabel(action)}" for ${name}`;
  }
  return { actor, text };
}
