import { describe, it, expect } from 'vitest';
import { accountFingerprint, actionLabel, describeEvent } from '@/app/dashboard/audit/audit-text';

const sentence = (event: Partial<Parameters<typeof describeEvent>[0]>) => {
  const { actor, text } = describeEvent({
    action: 'user_deleted', objectType: 'user', objectName: 'Bob', performedBy: 'Anna', failed: false, ...event,
  });
  return actor ? `${actor} ${text}` : text;
};

describe('audit text', () => {
  it('says who did what', () => {
    expect(sentence({})).toBe('Anna deleted user Bob');
    expect(sentence({ action: 'user_password_reset' })).toBe('Anna reset the password of Bob');
    expect(sentence({ action: 'ou_moved', objectName: 'Sales' })).toBe('Anna moved OU Sales');
    expect(sentence({ action: 'group_member_added' })).toBe('Anna added Bob to a group');
    expect(sentence({ action: 'group_member_added', objectType: 'group', objectName: 'VPN' })).toBe('Anna added a member to VPN');
  });

  it('names the second object when the log knows it', () => {
    const group = { dn: 'CN=VPN,DC=x', name: 'VPN' };
    const member = { dn: 'CN=Bob,DC=x', name: 'Bob' };
    expect(sentence({ action: 'group_member_added', objectType: 'group', objectName: 'VPN', group, member })).toBe('Anna added Bob to VPN');
    expect(sentence({ action: 'group_member_removed', group, member, failed: true })).toBe('Anna could not remove Bob from VPN');
    expect(sentence({ action: 'object_moved', newDn: 'CN=Bob,OU=IT,OU=Staff,DC=x' })).toBe('Anna moved Bob to Staff / IT');
    expect(sentence({ action: 'ou_modified', objectName: 'Sales', newDn: 'OU=Shops,DC=x' })).toBe('Anna renamed OU Sales to Shops');
    expect(sentence({ action: 'gpo_linked', objectName: 'Base', linkedTo: { dn: 'OU=IT,DC=x', name: 'IT' } })).toBe('Anna linked GPO Base to IT');
    expect(sentence({ action: 'groups_cloned', copiedFrom: member, objectName: 'Eva' })).toBe('Anna copied group memberships from Bob to Eva');
  });

  it('tells what an event is about when its action does not', () => {
    expect(sentence({ action: 'user_modified', details: 'Passkey registered (Windows Hello, AAGUID 1)' })).toBe('Anna registered a passkey');
    expect(sentence({ action: 'export', objectName: 'users' })).toBe('Anna exported a list of users');
    expect(sentence({ action: 'settings_modified', objectType: 'system', objectName: 'Password rules' })).toBe('Anna changed Password rules');
    expect(actionLabel('settings_modified')).toBe('Settings changed');
    expect(sentence({ action: 'account_locked', performedBy: 'SYSTEM' })).toBe('Sign-in blocked for Bob after repeated failures');
  });

  it('keeps fingerprints and IDs out of the sentence', () => {
    const outside = { action: 'account_locked', objectType: 'system', objectName: 'account outside AD (fp 3f2a91c04b7e)', performedBy: 'Unknown' };
    expect(sentence(outside)).toBe('Sign-in blocked for an unknown account after repeated failures');
    // Not a name, so it is not set in stronger type.
    expect(describeEvent({ failed: false, ...outside }).parts).toContain('an unknown account');
    expect(accountFingerprint(outside.objectName)).toBe('3f2a91c04b7e');
    expect(accountFingerprint('Bob')).toBeUndefined();

    const policy = { objectType: 'gpo', objectName: '{6AC1786C-016F-11D2-945F-00C04FB984F9}', linkedTo: { dn: 'OU=IT,DC=x', name: 'IT' } };
    expect(sentence({ ...policy, action: 'gpo_unlinked', failed: true })).toBe('Anna could not unlink an unknown policy from IT');
    expect(sentence({ ...policy, action: 'gpo_link_modified' })).toBe('Anna changed the link of an unknown policy to IT');
    expect(sentence({ ...policy, action: 'gpo_modified', performedBy: 'System' })).toBe('An unknown policy was changed');
  });

  it('never reports a failed change as done', () => {
    expect(sentence({ failed: true })).toBe('Anna could not delete user Bob');
    expect(sentence({ failed: true, performedBy: 'System' })).toBe('User Bob could not be deleted');
  });

  it('does not invent an author', () => {
    expect(sentence({ action: 'group_modified', performedBy: 'Active Directory' })).toBe('Group Bob was changed');
    expect(sentence({ action: 'login_failed', performedBy: 'Unknown', failed: true })).toBe('Sign-in failed for Bob');
  });

  it('gives a readable label to actions it does not know', () => {
    expect(actionLabel('system_created')).toBe('Object created');
    expect(actionLabel('gpo_unlinked')).toBe('GPO unlinked');
    expect(actionLabel('local_group_member_added')).toBe('Local group member added');
  });
});
