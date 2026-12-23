/**
 * GPO Link Service
 * Handles Group Policy Object linking to OUs
 */

import { withLdap, LdapConnectionManager } from '../ldap';
import { DirectoryError } from '../ldap/errors';
import { toDirectoryError, compareAndSetAttribute } from '../ldap/utils';
import { LDAPSearchLimits } from '../config';
import { Attribute, Change } from 'ldapts';
import type { GPLink, GPLinkParsed } from '../types/gpo';
import { getGPOById, recordGpoAudit } from './gpo.service';
import { ldapCache } from '../cache/memory-cache';

/**
 * Best-effort resolution of a GPO's human-readable name + DN from an id/GUID,
 * for audit logging on paths that only carry the GUID. Falls back to the raw
 * id if the lookup fails — never throws, so it can't break the mutation.
 */
async function resolveGpoNameForAudit(idOrGuid: string): Promise<{ name: string; objectDn?: string }> {
  try {
    const gpo = await getGPOById(idOrGuid);
    return { name: gpo.displayName || gpo.cn, objectDn: gpo.dn };
  } catch {
    return { name: idOrGuid };
  }
}

// Cache the full-forest gPLink targets sweep. Link state can change via
// the GPO admin UI itself, so we keep the TTL short and invalidate on every
// mutation path in this file.
const GPLINK_TARGETS_CACHE_KEY = 'gplink-targets';
const GPLINK_TARGETS_TTL_MS = 90 * 1000; // 90 seconds

export interface GPOAssignment {
  targetDN: string;
  targetName: string;
  targetType: 'domain' | 'ou' | 'unknown';
  enabled: boolean;
  enforced: boolean;
  order: number;
}

interface GPLinkTarget {
  dn: string;
  name: string;
  type: 'domain' | 'ou' | 'unknown';
  gPLink: string;
}

const GP_LINK_DISABLED = 1;
const GP_LINK_ENFORCED = 2;

function normalizeGuid(value: string): string {
  return value.replace(/[{}]/g, '').toLowerCase();
}

function normalizeLinkOptions(options: number): { enabled: boolean; enforced: boolean } {
  return {
    enabled: (options & GP_LINK_DISABLED) === 0,
    enforced: (options & GP_LINK_ENFORCED) !== 0,
  };
}

function encodeLinkOptions(link: Pick<GPLink, 'enabled' | 'enforced'>): number {
  let options = 0;
  if (!link.enabled) options |= GP_LINK_DISABLED;
  if (link.enforced) options |= GP_LINK_ENFORCED;
  return options;
}

function stripLDAPPrefix(value: string): string {
  return value.replace(/^LDAP:\/\//i, '');
}

function getTargetType(value: unknown): 'domain' | 'ou' | 'unknown' {
  const objectClasses = Array.isArray(value) ? value.map(item => String(item).toLowerCase()) : [String(value || '').toLowerCase()];

  if (objectClasses.includes('domaindns') || objectClasses.includes('domain')) {
    return 'domain';
  }

  if (objectClasses.includes('organizationalunit')) {
    return 'ou';
  }

  return 'unknown';
}

function getTargetName(entry: Record<string, unknown>, type: GPLinkTarget['type']): string {
  if (type === 'ou') {
    return String(entry.ou || entry.name || entry.distinguishedName || entry.dn || '');
  }

  return String(entry.name || entry.distinguishedName || entry.dn || '');
}

/**
 * Parse a gPLink value. AD stores the link with the highest precedence last, so
 * the list is reversed: index 0 is link order 1, as administrators see it.
 */
export function parseGPLink(gPLinkValue: string | null): GPLinkParsed {
  const links: GPLink[] = [];

  if (!gPLinkValue || gPLinkValue === '') {
    return { links, gPOptions: 0 };
  }

  const linkMatches = gPLinkValue.matchAll(/\[\s*LDAP:\/\/([^;\]]+);(\d+)\]/gi);

  for (const match of linkMatches) {
    const gpoDn = stripLDAPPrefix(match[1].trim());
    const options = parseInt(match[2], 10) || 0;
    const guidMatch = gpoDn.match(/CN=\{([^}]+)\}/i);

    if (!guidMatch) {
      continue;
    }

    const { enabled, enforced } = normalizeLinkOptions(options);

    links.unshift({
      gpoGuid: `{${guidMatch[1]}}`,
      gpoDn,
      enabled,
      enforced,
      order: 0,
    });
  }

  links.forEach((link, index) => { link.order = index; });
  return { links, gPOptions: 0 };
}

/** Inverse of parseGPLink: the link with the lowest order number is written last. */
export function buildGPLinkValue(links: GPLink[]): string {
  return [...links]
    .sort((a, b) => b.order - a.order)
    .map(link => `[LDAP://${stripLDAPPrefix(link.gpoDn)};${encodeLinkOptions(link)}]`)
    .join('');
}

/** ldapts returns an empty array for an absent attribute, which also counts as 0. */
export function parseGPOptions(gPOptionsValue: unknown): number {
  return parseInt(String(gPOptionsValue), 10) || 0;
}

export async function getGPLinksForOU(ouDn: string): Promise<GPLinkParsed> {
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(ouDn, {
        scope: 'base',
        attributes: ['gPLink', 'gPOptions'],
      });

      if (searchEntries.length === 0) {
        throw new DirectoryError('OU not found');
      }

      const entry = searchEntries[0];
      // ldapts returns an empty array for an absent attribute.
      const raw = typeof entry.gPLink === 'string' ? entry.gPLink : null;

      return {
        links: parseGPLink(raw).links,
        gPOptions: parseGPOptions(entry.gPOptions),
        raw,
      };
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

async function getGPLinkTargets(): Promise<GPLinkTarget[]> {
  // Serve from cache when warm — this is a full forest (gPLink=*)
  // subtree search and runs on every GPO detail load.
  const cached = ldapCache.get<GPLinkTarget[]>(GPLINK_TARGETS_CACHE_KEY);
  if (cached) return cached;

  const targets = await LdapConnectionManager.getInstance().withLdap(async (client) => {
    const searchBase = process.env.LDAP_SEARCH_BASE || process.env.LDAP_BASE_DN || '';

    const { searchEntries } = await client.search(searchBase, {
      filter: '(gPLink=*)',
      scope: 'sub',
      attributes: ['distinguishedName', 'name', 'ou', 'objectClass', 'gPLink'],
      paged: { pageSize: LDAPSearchLimits.serverPageSize },
    });

    return searchEntries
      .map((entry: Record<string, unknown>) => {
        const type = getTargetType(entry.objectClass);
        const dn = String(entry.distinguishedName || entry.dn || '');
        const gPLink = String(entry.gPLink || '');

        return {
          dn,
          name: getTargetName(entry, type),
          type,
          gPLink,
        };
      })
      .filter(target => target.dn && target.gPLink.trim() !== '');
  }, { idempotent: true });

  ldapCache.set(GPLINK_TARGETS_CACHE_KEY, targets, GPLINK_TARGETS_TTL_MS);
  return targets;
}

export async function getGPOAssignments(gpoId: string): Promise<GPOAssignment[]> {
  try {
    const gpo = await getGPOById(gpoId);
    const normalizedGpoId = normalizeGuid(gpo.id);
    const targets = await getGPLinkTargets();

    const assignments: GPOAssignment[] = [];

    for (const target of targets) {
      const parsed = parseGPLink(target.gPLink);
      const match = parsed.links.find(link => normalizeGuid(link.gpoGuid) === normalizedGpoId);

      if (match) {
        assignments.push({
          targetDN: target.dn,
          targetName: target.name,
          targetType: target.type,
          enabled: match.enabled,
          enforced: match.enforced,
          order: match.order + 1,
        });
      }
    }

    return assignments.sort((a, b) => {
      if (a.targetType !== b.targetType) {
        return a.targetType === 'domain' ? -1 : 1;
      }

      return a.targetName.localeCompare(b.targetName);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Build a map of GPO-GUID → its OU/domain assignments in ONE forest sweep.
 *
 * The GPO list page needs the link count (and target names) for every policy
 * at once. Calling getGPOAssignments() per-GPO would re-run getGPLinkTargets()
 * for each — but that sweep is the whole forest and is already cached, so we
 * instead iterate the cached target set a single time and bucket every link
 * by the GPO it points at. Keyed by normalizeGuid(gpo.id) so callers can look
 * up with either the braced CN or a bare GUID.
 */
export async function getAssignmentsByGpo(): Promise<Map<string, GPOAssignment[]>> {
  const targets = await getGPLinkTargets();
  const byGpo = new Map<string, GPOAssignment[]>();

  for (const target of targets) {
    const parsed = parseGPLink(target.gPLink);
    for (const link of parsed.links) {
      const key = normalizeGuid(link.gpoGuid);
      const list = byGpo.get(key) ?? [];
      list.push({
        targetDN: target.dn,
        targetName: target.name,
        targetType: target.type,
        enabled: link.enabled,
        enforced: link.enforced,
        order: link.order + 1,
      });
      byGpo.set(key, list);
    }
  }

  // Stable ordering per GPO: domain first, then OUs by name.
  for (const list of byGpo.values()) {
    list.sort((a, b) => {
      if (a.targetType !== b.targetType) return a.targetType === 'domain' ? -1 : 1;
      return a.targetName.localeCompare(b.targetName);
    });
  }

  return byGpo;
}

/**
 * Read, change and write the links of an OU. A concurrent change is detected,
 * and `change` then runs once more on the fresh list.
 */
async function changeGPLinks(ouDn: string, change: (links: GPLink[]) => GPLink[]): Promise<void> {
  try {
    await withLdap((client, signal) =>
      compareAndSetAttribute(client, ouDn, 'gPLink', (raw) =>
        buildGPLinkValue(change(parseGPLink(raw).links).map((link, order) => ({ ...link, order }))),
        [],
        signal
      )
    );
  } finally {
    // All link and unlink operations go through here or setGPLinksForOU. A write
    // that failed with a timeout may still have been applied.
    ldapCache.delete(GPLINK_TARGETS_CACHE_KEY);
  }
}

function findLink(links: GPLink[], gpoId: string): GPLink | undefined {
  return links.find(link => normalizeGuid(link.gpoGuid) === normalizeGuid(gpoId));
}

/**
 * Link a GPO to an OU, or change an existing link. `options.order` is the link
 * order (1 = highest precedence). A new link without it goes last. An existing
 * link keeps every option that is not given.
 */
export async function linkGPOToOU(
  gpoId: string,
  ouDn: string,
  options?: { enabled?: boolean; enforced?: boolean; order?: number },
  performedBy = 'System'
): Promise<void> {
  try {
    const gpo = await getGPOById(gpoId);
    const written = { enabled: true, enforced: false };

    await changeGPLinks(ouDn, (links) => {
      const existing = findLink(links, gpo.id);
      written.enabled = options?.enabled ?? existing?.enabled ?? true;
      written.enforced = options?.enforced ?? existing?.enforced ?? false;

      const others = links.filter(link => link !== existing);
      const position = options?.order !== undefined
        ? Math.max(0, options.order - 1)
        : existing ? existing.order : others.length;
      others.splice(position, 0, { gpoGuid: gpo.id, gpoDn: gpo.dn, ...written, order: position });
      return others;
    });

    await recordGpoAudit('gpo_linked', gpo.displayName || gpo.cn, performedBy, {
      objectDn: gpo.dn,
      details: `Linked to ${ouDn} (enabled=${written.enabled}, enforced=${written.enforced})`,
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

export async function unlinkGPOFromOU(gpoId: string, ouDn: string, performedBy = 'System'): Promise<void> {
  try {
    await changeGPLinks(ouDn, (links) => {
      const existing = findLink(links, gpoId);
      if (!existing) throw new DirectoryError('GPO link not found on this OU');
      return links.filter(link => link !== existing);
    });

    // This path only carries the GUID; resolve a friendly name best-effort.
    const { name, objectDn } = await resolveGpoNameForAudit(gpoId);
    await recordGpoAudit('gpo_unlinked', name, performedBy, {
      objectDn,
      details: `Unlinked from ${ouDn}`,
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Replace the whole link list of an OU. Pass the `raw` value of the
 * getGPLinksForOU result that `links` was made from; the write is refused when
 * the links have changed since that read.
 */
export async function setGPLinksForOU(ouDn: string, links: GPLink[], expectedRaw?: string | null): Promise<void> {
  try {
    let expected = expectedRaw;
    await withLdap((client, signal) =>
      compareAndSetAttribute(client, ouDn, 'gPLink', (raw) => {
        if (expected !== undefined && raw !== expected) {
          throw new DirectoryError('The GPO links were changed by someone else at the same time. Reload them and try again');
        }
        expected = raw;
        return buildGPLinkValue(links);
      }, [], signal)
    );
  } catch (error) {
    throw toDirectoryError(error);
  } finally {
    ldapCache.delete(GPLINK_TARGETS_CACHE_KEY);
  }
}

async function changeLinkOption(
  ouDn: string,
  gpoGuid: string,
  option: Partial<Pick<GPLink, 'enabled' | 'enforced'>>,
  verb: string,
  performedBy: string
): Promise<void> {
  try {
    await changeGPLinks(ouDn, (links) => {
      const existing = findLink(links, gpoGuid);
      if (!existing) throw new DirectoryError('GPO link not found on this OU');
      Object.assign(existing, option);
      return links;
    });

    const { name, objectDn } = await resolveGpoNameForAudit(gpoGuid);
    await recordGpoAudit('gpo_link_modified', name, performedBy, {
      objectDn,
      details: `${verb} link on ${ouDn}`,
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

export async function enableGPLink(ouDn: string, gpoGuid: string, performedBy = 'System'): Promise<void> {
  await changeLinkOption(ouDn, gpoGuid, { enabled: true }, 'enabled', performedBy);
}

export async function disableGPLink(ouDn: string, gpoGuid: string, performedBy = 'System'): Promise<void> {
  await changeLinkOption(ouDn, gpoGuid, { enabled: false }, 'disabled', performedBy);
}

export async function enforceGPLink(ouDn: string, gpoGuid: string, performedBy = 'System'): Promise<void> {
  await changeLinkOption(ouDn, gpoGuid, { enforced: true }, 'enforced', performedBy);
}

export async function unenforceGPLink(ouDn: string, gpoGuid: string, performedBy = 'System'): Promise<void> {
  await changeLinkOption(ouDn, gpoGuid, { enforced: false }, 'unenforced', performedBy);
}

export async function blockInheritance(ouDn: string): Promise<void> {
  try {
    await withLdap(async (client) => {
      const GP_OPTIONS_BLOCK = 1;

      await client.modify(ouDn, [
        new Change({
          operation: 'replace',
          modification: new Attribute({ type: 'gPOptions', values: [GP_OPTIONS_BLOCK.toString()] }),
        }),
      ]);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

export async function unblockInheritance(ouDn: string): Promise<void> {
  try {
    await withLdap(async (client) => {
      await client.modify(ouDn, [
        new Change({
          operation: 'replace',
          modification: new Attribute({ type: 'gPOptions', values: ['0'] }),
        }),
      ]);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

export async function getGPOptions(ouDn: string): Promise<number> {
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(ouDn, {
        scope: 'base',
        attributes: ['gPOptions'],
      });

      if (searchEntries.length === 0) {
        throw new DirectoryError('OU not found');
      }

      return parseGPOptions(searchEntries[0].gPOptions);
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}
