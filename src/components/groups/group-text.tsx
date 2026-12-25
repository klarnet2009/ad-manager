import { Mail, UsersRound } from 'lucide-react';
import type { GroupRow } from '@/lib/types/dto';

export const SCOPE_LABELS: Record<GroupRow['groupScope'], string> = { Global: 'Global', DomainLocal: 'Domain local', Universal: 'Universal' };

/** Why Domain Users and the like show no number. Without it "0" would say that nobody is in them. */
export const PRIMARY_NOT_COUNTED = 'Members by primary group are not counted';

/** AD refuses it. For one group and for several. */
export const PRIMARY_NOT_DELETED = 'The primary group of an account cannot be deleted';

/** "1,500+": a list row holds only the first members of a large group, and nobody counts the members by primary group. */
export const memberCountText = (group: Pick<GroupRow, 'memberCount' | 'membersArePartial' | 'hasPrimaryMembers'>) =>
  group.hasPrimaryMembers && group.memberCount === 0 ? '—' : `${group.memberCount.toLocaleString('en')}${group.membersArePartial || group.hasPrimaryMembers ? '+' : ''}`;

export const countGroups = (count: number) => `${count.toLocaleString('en')} ${count === 1 ? 'group' : 'groups'}`;

/** Security groups give access, distribution groups are only for mail. */
export function GroupIcon({ type, className }: { type: GroupRow['groupType']; className?: string }) {
  const Icon = type === 'Security' ? UsersRound : Mail;
  return <Icon className={className} aria-hidden="true" />;
}
