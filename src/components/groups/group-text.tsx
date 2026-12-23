import { Mail, UsersRound } from 'lucide-react';
import type { GroupRow } from '@/lib/types/dto';

export const SCOPE_LABELS: Record<GroupRow['groupScope'], string> = { Global: 'Global', DomainLocal: 'Domain local', Universal: 'Universal' };

/** Why Domain Users and the like show no number. Without it "0" would say that nobody is in them. */
export const PRIMARY_NOT_COUNTED = 'Members by primary group are not counted';

/** A list row holds only the first members of a large group: "1,500+". */
export const memberCountText = (group: Pick<GroupRow, 'memberCount' | 'membersArePartial' | 'hasPrimaryMembers'>) =>
  group.hasPrimaryMembers ? '—' : `${group.memberCount.toLocaleString('en')}${group.membersArePartial ? '+' : ''}`;

export const countGroups = (count: number) => `${count.toLocaleString('en')} ${count === 1 ? 'group' : 'groups'}`;

/** Security groups give access, distribution groups are only for mail. */
export function GroupIcon({ type, className }: { type: GroupRow['groupType']; className?: string }) {
  const Icon = type === 'Security' ? UsersRound : Mail;
  return <Icon className={className} aria-hidden="true" />;
}
