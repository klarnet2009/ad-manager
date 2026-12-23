import { ApiError, containerPath, gpoKey } from '@/lib/query';
import type { AuditEvent, GpoLink, GpoRow, GpoStatus } from '@/lib/types/dto';
import { GPO_STATUS_FLAGS } from '@/lib/types/dto';
import { rdnType } from '@/lib/utils/dn-helpers';
import { isInDomainControllersOu } from '@/lib/utils/dn-scope';

export const POLICY_STATUS: Record<GpoStatus, string> = {
  'All Enabled': 'Enabled',
  'User Disabled': 'User settings disabled',
  'Computer Disabled': 'Computer settings disabled',
  'All Disabled': 'All settings disabled',
};

export const POLICY_STATUS_OPTIONS = (Object.keys(POLICY_STATUS) as GpoStatus[]).map((value) => ({ value, label: POLICY_STATUS[value] }));

export const NO_LINKS_READ = 'The links could not be read';

/** Which part of a link a switch changes. */
export type LinkFlag = 'enabled' | 'enforced';

/** A link that reaches the domain controllers is not changed without a question. */
export function linkReach(targetDN: string): 'domain' | 'controllers' | null {
  if (rdnType(targetDN) === 'DC') return 'domain';
  return isInDomainControllersOu(targetDN) ? 'controllers' : null;
}

/** The title of a message about a change that failed, or whose answer never came. */
export const failureTitle = (error: unknown, refused: string, unknown: string): string =>
  error instanceof ApiError && error.outcomeUnknown ? unknown : refused;

/** The two counters that AD keeps in one number. */
export const versionText = (version: number): string => `Computer ${version & 0xffff}, user ${version >>> 16}`;

export function linksText(links: GpoLink[]): string {
  return links.map((link) => `${containerPath(link.targetDN)}${link.enabled ? '' : ' (link disabled)'}`).join(' · ');
}

/** By name, description or GUID, which event logs show. */
export function matchesPolicy(gpo: GpoRow, search: string): boolean {
  const term = search.trim().toLowerCase();
  return !term || gpo.name.toLowerCase().includes(term) || gpo.description.toLowerCase().includes(term) || gpoKey(gpo.id).includes(gpoKey(term));
}

const statusOfFlags = (flags: unknown): string => {
  const status = POLICY_STATUS_OPTIONS.find(({ value }) => GPO_STATUS_FLAGS[value] === Number(flags));
  return status?.label ?? String(flags);
};

/** What one event of the history did, a line for each change. */
export function historyLines({ action, linkedTo, changes = {}, details }: AuditEvent): string[] {
  const place = linkedTo ? containerPath(linkedTo.dn) : 'an OU';
  if (action === 'gpo_linked') return [`Linked to ${place}`];
  if (action === 'gpo_unlinked') return [`Unlinked from ${place}`];
  const lines = Object.entries(changes).map(([field, { old, new: now }]) => {
    switch (field) {
      case 'enabled':
        return `Link to ${place} ${now ? 'enabled' : 'disabled'}`;
      case 'enforced':
        return now ? `Enforced on ${place}` : `No longer enforced on ${place}`;
      case 'flags':
        return `Status: ${statusOfFlags(old)} → ${statusOfFlags(now)}`;
      case 'displayName':
        return `Name: ${old || 'empty'} → ${now || 'empty'}`;
      default:
        return `${field.charAt(0).toUpperCase()}${field.slice(1)}: ${old || 'empty'} → ${now || 'empty'}`;
    }
  });
  if (lines.length > 0) return lines;
  return [action === 'gpo_link_modified' ? `Link to ${place} changed` : details || 'Changed'];
}
