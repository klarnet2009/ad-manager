export interface Group {
  id: string;
  cn: string;
  name: string;
  samAccountName?: string;
  description: string;
  groupType: 'Security' | 'Distribution';
  groupScope: 'Global' | 'DomainLocal' | 'Universal';
  mail: string;
  managedBy: string;
  members: string[];
  /** `members` holds only the first part of a large group */
  membersArePartial?: boolean;
  memberOf: string[];
  notes: string;
  whenCreated: string;
  whenChanged: string;
}

/** "1500+" when the list row holds only the first part of the members. */
export const memberCount = (group: Pick<Group, 'members' | 'membersArePartial'>) =>
  `${group.members.length}${group.membersArePartial ? '+' : ''}`;

/** One shape for list rows and for a single group opened by link. */
export function toGroupRow(g: any, index = 0): Group {
  const flags = parseInt(String(g.groupType || '0'), 10);
  const isSecurity = (flags & 0x80000000) !== 0;
  const groupScope = (flags & 0x4) !== 0 ? 'DomainLocal' : (flags & 0x8) !== 0 ? 'Universal' : 'Global';

  return {
    id: g.dn || String(Date.now() + index),
    cn: g.cn || '',
    name: g.cn || g.sAMAccountName || g.samAccountName || '',
    samAccountName: g.sAMAccountName || g.samAccountName || '',
    description: g.description || '',
    groupType: isSecurity ? 'Security' : 'Distribution',
    groupScope,
    mail: g.mail || '',
    managedBy: g.managedBy || '',
    members: g.member || [],
    membersArePartial: g.memberIsPartial === true,
    memberOf: g.memberOf || [],
    notes: '',
    whenCreated: g.whenCreated || '',
    whenChanged: g.whenChanged || '',
  };
}
