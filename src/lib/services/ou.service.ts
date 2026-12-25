/**
 * Organizational Unit (OU) Service
 * Handles all OU-related operations with Active Directory
 */

import { getCachedList, withLdap } from '../ldap';
import { DirectoryError } from '../ldap/errors';
import { toDirectoryError, extractEntryData, replaceAttribute, readBackWarning } from '../ldap/utils';
import { GroupTypeFlags, LDAPSearchLimits } from '../config';
import { escapeDNValue, parseAccountState } from '../ldap/queries';
import { getAllGPOs } from './gpo.service';
import { parseGPLink, parseGPOptions } from './gpo-link.service';
import { isDnUnderBase, isDnInUserScope } from '../utils/dn-scope';
import { parentDn as dnParent, rdnValue, rdnValueEscaped } from '../utils/dn-helpers';
import { parseAdTime } from '../utils/ad-time';
import type { Change } from 'ldapts';

export interface ADOU {
  dn: string;
  name: string;
  description?: string;
  managedBy?: string;
  gPLink?: string;
  whenCreated?: Date;
  whenChanged?: Date;
  /** True when policies linked above this OU do not apply to it, except enforced ones. */
  blocksInheritance: boolean;
  /** Only the links on this OU itself. Order 1 has the highest precedence. */
  linkedPolicies?: LinkedPolicy[];
}

export interface LinkedPolicy {
  gpoId: string;
  /** The GUID when the policy cannot be read or no longer exists. */
  gpoName: string;
  enabled: boolean;
  enforced: boolean;
  order: number;
}

export interface CreateOUInput {
  name: string;
  parentDn: string;
  description?: string;
  managedBy?: string;
}

export interface UpdateOUInput {
  description?: string;
  managedBy?: string;
}

/** AD refuses an unpaged search with more than 1000 results. */
const paged = { pageSize: LDAPSearchLimits.serverPageSize };

const OUAttributes = [
  'dn',
  'ou',
  'name',
  'description',
  'managedBy',
  'gPLink',
  'gPOptions',
  'whenCreated',
  'whenChanged',
];

/**
 * Parse OU entry from LDAP
 */
function parseOUEntry(entry: any): ADOU {
  const getString = (val: any): string => {
    if (Array.isArray(val)) return String(val[0] || '');
    return String(val || '');
  };

  return {
    dn: getString(entry.dn),
    name: getString(entry.ou || entry.name),
    description: getString(entry.description),
    managedBy: getString(entry.managedBy),
    gPLink: getString(entry.gPLink),
    blocksInheritance: (parseGPOptions(entry.gPOptions) & 1) !== 0,
    whenCreated: parseAdTime(getString(entry.whenCreated)) ?? undefined,
    whenChanged: parseAdTime(getString(entry.whenChanged)) ?? undefined,
  };
}

/**
 * List all OUs in the directory
 */
export async function listOUs(baseDn?: string): Promise<ADOU[]> {
  // When a baseDn is supplied (typically from a request),
  // reject anything outside LDAP_BASE_DN — otherwise a caller could traverse
  // into the Configuration / Schema partition.
  if (baseDn && !isDnUnderBase(baseDn)) {
    throw new Error('Search base DN not in scope');
  }
  try {
    return await withLdap(async (client) => {
      const searchBase = baseDn || process.env.LDAP_BASE_DN || '';
      const searchFilter = '(objectClass=organizationalUnit)';

      const { searchEntries } = await client.search(searchBase, {
        filter: searchFilter,
        scope: 'sub',
        attributes: OUAttributes,
        paged,
      });

      return searchEntries.map(entry => parseOUEntry(extractEntryData(entry)));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/** Add the policies that are linked to each OU, by name. */
export async function withLinkedPolicies(ous: ADOU[]): Promise<ADOU[]> {
  const names = await getCachedList('gpo-names', async () =>
    new Map((await getAllGPOs()).map((gpo) => [gpo.id.toLowerCase(), gpo.displayName || gpo.cn]))
  ).catch((error: unknown) => {
    console.error('[LDAP] Policy names could not be read, so links show the GUID:', error);
    return new Map<string, string>();
  });
  return ous.map((ou) => ({
    ...ou,
    linkedPolicies: parseGPLink(ou.gPLink ?? null).links.map(({ gpoGuid, enabled, enforced, order }) => ({
      gpoId: gpoGuid,
      gpoName: names.get(gpoGuid.toLowerCase()) ?? gpoGuid,
      enabled,
      enforced,
      order: order + 1,
    })),
  }));
}

/**
 * Get OU by DN
 */
export async function getOU(dn: string): Promise<ADOU> {
  // Reject DNs outside the configured base / inside AD-internal
  // partitions before issuing the LDAP search.
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(dn, {
        scope: 'base',
        attributes: OUAttributes,
      });

      if (searchEntries.length === 0) {
        throw new Error('OU not found');
      }

      return parseOUEntry(extractEntryData(searchEntries[0]));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get object counts in OU
 */
export async function getOUObjectCounts(dn: string): Promise<{ users: number; groups: number; computers: number; ous: number }> {
  // The dn parameter is used as a search base — reject
  // anything outside the user scope.
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  try {
    return await withLdap(async (client) => {
      const counts = { users: 0, groups: 0, computers: 0, ous: 0 };

      const usersResult = await client.search(dn, {
        filter: '(&(objectClass=user)(!(objectClass=computer)))',
        scope: 'one',
        attributes: ['dn'],
        paged,
      });
      counts.users = usersResult.searchEntries.length;

      const groupsResult = await client.search(dn, {
        filter: '(objectClass=group)',
        scope: 'one',
        attributes: ['dn'],
        paged,
      });
      counts.groups = groupsResult.searchEntries.length;

      const computersResult = await client.search(dn, {
        filter: '(objectClass=computer)',
        scope: 'one',
        attributes: ['dn'],
        paged,
      });
      counts.computers = computersResult.searchEntries.length;

      const ousResult = await client.search(dn, {
        filter: '(objectClass=organizationalUnit)',
        scope: 'one',
        attributes: ['dn'],
        paged,
      });
      counts.ous = ousResult.searchEntries.length;

      return counts;
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

const LISTED_CLASSES = '(|(objectClass=user)(objectClass=group)(objectClass=computer)(objectClass=organizationalUnit))';

/** What an OU holds directly besides users, groups, computers and OUs, such as contacts and printers. It keeps the OU from being deleted. */
export async function getOtherObjects(dn: string): Promise<{ dn: string; name: string; objectClass: string }[]> {
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(dn, {
        filter: `(!${LISTED_CLASSES})`,
        scope: 'one',
        attributes: ['name', 'objectClass'],
        paged,
      });
      return searchEntries.map((entry) => ({
        dn: entry.dn,
        name: rdnValue(entry.dn),
        // The directory lists the classes from "top" to the exact one.
        objectClass: String([entry.objectClass ?? []].flat().at(-1) ?? ''),
      }));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Create new OU. `warnings` is set when the OU was created but could not be read back.
 */
export async function createOU(input: CreateOUInput): Promise<ADOU & { warnings?: string[] }> {
  // parentDn comes from request input — validate before
  // composing the new DN; escape the OU name per RFC 4514.
  if (!isDnInUserScope(input.parentDn)) {
    throw new Error('Parent DN not in scope');
  }
  try {
    const escapedName = escapeDNValue(input.name);
    const dn = `OU=${escapedName},${input.parentDn}`;

    const attributes: Record<string, string | string[]> = {
      objectClass: ['top', 'organizationalUnit'],
      // `ou` is an attribute value, not a DN component — pass the plain name.
      ou: input.name,
    };

    if (input.description) attributes.description = input.description;
    if (input.managedBy) attributes.managedBy = input.managedBy;

    await withLdap(async (client) => {
      await client.add(dn, attributes);
    });

    try {
      return await getOU(dn);
    } catch (error) {
      // The OU exists, so answer with the values that were just written.
      return { ...parseOUEntry({ dn, ...attributes }), warnings: [readBackWarning(error)] };
    }
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Update OU
 */
export async function updateOU(dn: string, input: UpdateOUInput): Promise<void> {
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  try {
    await withLdap(async (client) => {
      const changes: Change[] = [];
      if (input.description !== undefined) {
        changes.push(replaceAttribute('description', input.description));
      }
      if (input.managedBy !== undefined) {
        changes.push(replaceAttribute('managedBy', input.managedBy));
      }

      if (changes.length === 0) {
        return;
      }

      await client.modify(dn, changes);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Delete OU (must be empty)
 */
export async function deleteOU(dn: string): Promise<void> {
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  try {
    await withLdap(async (client, signal) => {
      const { searchEntries } = await client.search(dn, {
        filter: '(objectClass=*)',
        scope: 'one',
        attributes: ['dn'],
        sizeLimit: 1,
      });

      if (searchEntries.length > 0) {
        throw new DirectoryError('Cannot delete OU: it contains objects. Move or delete them first.');
      }

      signal.throwIfAborted();
      await client.del(dn);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Rename OU. Returns the new DN as the directory writes it: it may escape other
 * characters than this app does, and the pages find an OU by the text of its DN.
 */
export async function renameOU(dn: string, newName: string): Promise<string> {
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  try {
    // DN-aware parent extraction + RFC 4514 value escape.
    const parent = dnParent(dn);
    const newRdn = `OU=${escapeDNValue(newName)}`;
    const newDn = parent ? `${newRdn},${parent}` : newRdn;
    await withLdap(async (client) => {
      await client.modifyDN(dn, newRdn);
    });

    // The OU is renamed, so a failure from here on is not one of the rename.
    return await getOU(newDn).then((ou) => ou.dn || newDn, () => newDn);
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Move OU to different parent
 */
export async function moveOU(dn: string, newParentDn: string): Promise<string> {
  // Validate both endpoints sit under the user-scope subtree.
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  if (!isDnInUserScope(newParentDn)) {
    throw new Error('Target parent DN not in scope');
  }
  try {
    // Reuse the source DN's leading RDN value in its already-escaped form,
    // so an OU named e.g. "Sales\, EMEA" survives the move intact. A DN in
    // scope always has one.
    const newDn = `OU=${rdnValueEscaped(dn)},${newParentDn}`;
    await withLdap(async (client) => {
      await client.modifyDN(dn, newDn);
    });
    return newDn;
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get objects in OU
 */
export async function getOUContents(dn: string, objectType?: 'user' | 'group' | 'computer' | 'ou'): Promise<any[]> {
  // dn is used as a search base — reject anything outside the
  // user-scope subtree (Configuration / Schema partitions etc.).
  if (!isDnInUserScope(dn)) {
    throw new Error('OU not in scope');
  }
  try {
    return await withLdap(async (client) => {
      let filter: string;
      switch (objectType) {
        case 'user':
          filter = '(&(objectClass=user)(!(objectClass=computer)))';
          break;
        case 'group':
          filter = '(objectClass=group)';
          break;
        case 'computer':
          filter = '(objectClass=computer)';
          break;
        case 'ou':
          filter = '(objectClass=organizationalUnit)';
          break;
        default:
          filter = LISTED_CLASSES;
      }

      const { searchEntries } = await client.search(dn, {
        filter,
        scope: 'one',
        attributes: ['dn', 'cn', 'ou', 'name', 'objectClass', 'sAMAccountName', 'displayName', 'description', 'groupType',
          'userAccountControl', 'accountExpires', 'lockoutTime', 'msDS-User-Account-Control-Computed'],
        paged,
      });

      return searchEntries.map(entry => {
        const obj = extractEntryData(entry);
        const objectClasses = Array.isArray(obj.objectClass) ? obj.objectClass : [obj.objectClass];

        let type = 'unknown';
        if (objectClasses.includes('organizationalUnit')) type = 'ou';
        else if (objectClasses.includes('computer')) type = 'computer';
        else if (objectClasses.includes('group')) type = 'group';
        else if (objectClasses.includes('user')) type = 'user';

        return {
          dn: obj.dn,
          name: obj.cn || obj.ou || obj.name || '',
          displayName: obj.displayName || obj.cn || obj.ou || '',
          samAccountName: obj.sAMAccountName || '',
          description: obj.description || '',
          type,
          ...parseAccountState(obj),
          groupType: (Number(obj.groupType ?? 0) & GroupTypeFlags.SECURITY_ENABLED) !== 0 ? 'Security' : 'Distribution',
        };
      });
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}