import { describe, it, expect } from 'vitest';
import { actionLabel, describeEvent } from '@/app/dashboard/audit/audit-text';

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
