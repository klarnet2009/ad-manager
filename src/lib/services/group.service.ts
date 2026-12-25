/**
 * Group Service
 * Handles all group-related operations with Active Directory
 */

import { withLdap, countEntries, getCachedList } from '../ldap';
import { buildGroupFilter, parseGroupEntry, groupToLDAPAttributes, buildGroupDN, escapeLDAPFilter } from '../ldap/queries';
import { DirectoryError } from '../ldap/errors';
import { toDirectoryError, domainRootDn, sidToString, isValidGroupName, extractEntryData, replaceAttribute, changeGroupMember, readBackWarning } from '../ldap/utils';
import { DefaultGroupTypes, LDAPSearchBases, GroupAttributes, LDAPSearchLimits } from '../config';
import { compareBy, readSortedPage } from './sorted-list';
import { isDnInUserScope } from '../utils/dn-scope';
import { rdnValue } from '../utils/dn-helpers';
import type { ADGroup, CreateGroupInput, UpdateGroupInput, ListGroupsParams, PaginatedResponse } from '../types';
import { GroupType } from '../types';
import type { Client, Entry } from 'ldapts';

/** Server-sortable group sort keys. */
const GroupSortAttrs: Record<string, string> = {
  cn: 'cn',
  name: 'cn',
  samAccountName: 'sAMAccountName',
  description: 'description',
  whenCreated: 'whenCreated',
};

/**
 * List groups with pagination and filters
 */
export async function listGroups(params: ListGroupsParams = {}): Promise<PaginatedResponse<ADGroup>> {
  const { page, pageSize, sortBy = 'cn', sortOrder = 'asc', filter, groupType, groupScope, search } = params;
  const field = (sortBy === 'name' ? 'cn' : sortBy) as keyof ADGroup;
  try {
    const list = await readSortedPage<ADGroup>({
      key: 'groups',
      searchBase: params.ou || LDAPSearchBases.groups,
      filter: buildGroupFilter({
        search: search || filter,
        groupType: (groupType === 'security' || groupType === 'distribution') ? groupType : undefined,
        groupScope,
      }),
      attributes: GroupAttributes,
      parse: parseGroupEntry,
      sortAttribute: GroupSortAttrs[sortBy],
      compare: compareBy((group) => group[field], (group) => group.cn),
      sortOrder,
      page,
      pageSize,
    });
    return { ...list, items: await markPrimaryGroups(list.items) };
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Count groups matching a filter without loading entries (dashboard stats).
 */
export async function countGroups(params: { groupType?: string } = {}): Promise<number> {
  const searchBase = LDAPSearchBases.groups;
  const searchFilter = buildGroupFilter({
    groupType: (params.groupType === 'security' || params.groupType === 'distribution') ? params.groupType : undefined
  });

  try {
    return await getCachedList(`count:groups:${searchBase}:${searchFilter}`, () =>
      countEntries(searchBase, searchFilter),
    );
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Parse a group entry with its complete member list. AD returns at most 1500
 * values per read, under a key like `member;range=0-1499`; the last part ends in `*`.
 */
async function parseGroupWithAllMembers(client: Client, entry: Entry): Promise<ADGroup> {
  const member: string[] = [];
  let part = entry;

  for (;;) {
    // The key that was requested is also present, but empty, when AD answers with another range.
    const range = Object.entries(part).find(([key, values]) => /^member;range=/i.test(key) && values.length > 0);
    if (!range) break;
    member.push(...[range[1]].flat().map(String));

    const last = range[0].split('-')[1];
    if (last === '*') break;
    const { searchEntries } = await client.search(entry.dn, {
      scope: 'base',
      attributes: [`member;range=${Number(last) + 1}-*`],
    });
    if (searchEntries.length === 0) break;
    part = searchEntries[0];
  }

  const data = extractEntryData(entry);
  return parseGroupEntry(member.length > 0 ? { ...data, member } : data);
}

/** The groups that parseGroupEntry knows as primary groups, by the last part of their SID. */
const DEFAULT_PRIMARY_GROUPS = [513, 514, 515, 516, 521];

/**
 * The DNs, in lower case, of the other groups that are the primary group of some
 * account. Any group can be one, and AD does not name such accounts in `member`.
 * Empty when this cannot be found out, because the groups stay readable without it.
 */
async function otherPrimaryGroups(): Promise<Set<string>> {
  try {
    return await getCachedList('primary-groups', () => withLdap(async (client) => {
      const root = domainRootDn();
      const { searchEntries: accounts } = await client.search(root, {
        scope: 'sub',
        filter: `(&(primaryGroupID=*)${DEFAULT_PRIMARY_GROUPS.map((rid) => `(!(primaryGroupID=${rid}))`).join('')})`,
        attributes: ['primaryGroupID'],
        paged: { pageSize: LDAPSearchLimits.serverPageSize },
      });
      const rids = [...new Set(accounts.map((account) => String([account.primaryGroupID].flat()[0])))].filter((rid) => /^\d+$/.test(rid));
      if (rids.length === 0) return new Set<string>();

      const { searchEntries: [domain] } = await client.search(root, {
        scope: 'base', attributes: ['objectSid'], explicitBufferAttributes: ['objectSid'],
      });
      const domainSid = sidToString([domain.objectSid].flat()[0] as Buffer);
      const { searchEntries: groups } = await client.search(root, {
        scope: 'sub',
        filter: `(|${rids.map((rid) => `(objectSid=${domainSid}-${rid})`).join('')})`,
        attributes: ['1.1'],
        paged: { pageSize: LDAPSearchLimits.serverPageSize },
      });
      return new Set(groups.map((group) => group.dn.toLowerCase()));
    }, { idempotent: true }));
  } catch (error) {
    console.warn('[LDAP] Primary groups could not be read:', error instanceof Error ? error.name : error);
    return new Set();
  }
}

async function markPrimaryGroups<T extends ADGroup>(groups: T[]): Promise<T[]> {
  const primary = await otherPrimaryGroups();
  return groups.map((group) => (primary.has(group.dn.toLowerCase()) ? { ...group, hasPrimaryMembers: true } : group));
}

/**
 * Get group by DN
 */
export async function getGroup(dn: string): Promise<ADGroup> {
  // Refuse DNs outside the configured base / inside AD-internal
  // partitions before issuing the LDAP search.
  if (!isDnInUserScope(dn)) {
    throw new Error('Group not in scope');
  }
  try {
    const group = await withLdap(async (client) => {
      const { searchEntries } = await client.search(dn, {
        scope: 'base',
        attributes: GroupAttributes,
      });

      if (searchEntries.length === 0) {
        throw new Error('Group not found');
      }

      return parseGroupWithAllMembers(client, searchEntries[0]);
    }, { idempotent: true });
    return (await markPrimaryGroups([group]))[0];
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get group by samAccountName
 */
export async function getGroupBySamAccountName(samAccountName: string): Promise<ADGroup> {
  try {
    const group = await withLdap(async (client) => {
      const searchBase = LDAPSearchBases.groups;
      const searchFilter = `(&(objectClass=group)(sAMAccountName=${escapeLDAPFilter(samAccountName)}))`;

      const { searchEntries } = await client.search(searchBase, {
        filter: searchFilter,
        scope: 'sub',
        attributes: GroupAttributes,
      });

      if (searchEntries.length === 0) {
        throw new Error('Group not found');
      }

      return parseGroupWithAllMembers(client, searchEntries[0]);
    }, { idempotent: true });
    return (await markPrimaryGroups([group]))[0];
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Create new group. `warnings` is set when the group was created but could not be read back.
 */
export async function createGroup(input: CreateGroupInput): Promise<ADGroup & { warnings?: string[] }> {
  if (!isValidGroupName(input.samAccountName)) {
    throw new DirectoryError('Invalid group name. Use 1 to 64 characters, without a space or a dot at the end and without " / \\ [ ] : ; | = , + * ? < >');
  }

  try {
    const searchBase = LDAPSearchBases.groups;
    const dn = buildGroupDN(input.samAccountName, input.ou || searchBase);

    let groupTypeValue: number;
    switch (input.groupType) {
      case GroupType.SECURITY_GLOBAL:
        groupTypeValue = DefaultGroupTypes.SECURITY_GLOBAL;
        break;
      case GroupType.SECURITY_DOMAIN_LOCAL:
        groupTypeValue = DefaultGroupTypes.SECURITY_DOMAIN_LOCAL;
        break;
      case GroupType.SECURITY_UNIVERSAL:
        groupTypeValue = DefaultGroupTypes.SECURITY_UNIVERSAL;
        break;
      case GroupType.DISTRIBUTION_GLOBAL:
        groupTypeValue = DefaultGroupTypes.DISTRIBUTION_GLOBAL;
        break;
      case GroupType.DISTRIBUTION_DOMAIN_LOCAL:
        groupTypeValue = DefaultGroupTypes.DISTRIBUTION_DOMAIN_LOCAL;
        break;
      case GroupType.DISTRIBUTION_UNIVERSAL:
        groupTypeValue = DefaultGroupTypes.DISTRIBUTION_UNIVERSAL;
        break;
      default:
        groupTypeValue = DefaultGroupTypes.SECURITY_GLOBAL;
    }

    const attributes: Record<string, string | string[]> = {
      objectClass: ['top', 'group'],
      sAMAccountName: input.samAccountName,
      cn: input.cn,
      groupType: groupTypeValue.toString(),
    };

    if (input.description) attributes.description = input.description;
    if (input.managedBy) attributes.managedBy = input.managedBy;

    await withLdap(async (client) => {
      await client.add(dn, attributes);
    });

    try {
      return await getGroupBySamAccountName(input.samAccountName);
    } catch (error) {
      // The group exists, so answer with the values that were just written.
      return { ...parseGroupEntry({ dn, ...attributes }), warnings: [readBackWarning(error)] };
    }
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Update group
 */
export async function updateGroup(dn: string, input: UpdateGroupInput): Promise<void> {
  try {
    await withLdap(async (client) => {
      const attrs = groupToLDAPAttributes(input);

      if (Object.keys(attrs).length === 0) {
        return;
      }

      await client.modify(dn, Object.entries(attrs).map(([type, value]) =>
        replaceAttribute(type, value as string)
      ));
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/** Does any account have this group as its primary group right now? */
async function isPrimaryGroup(client: Client, dn: string): Promise<boolean> {
  const { searchEntries: [group] } = await client.search(dn, { scope: 'base', attributes: ['primaryGroupToken'] });
  const { searchEntries } = await client.search(domainRootDn(), {
    scope: 'sub',
    filter: `(primaryGroupID=${escapeLDAPFilter(String(group.primaryGroupToken))})`,
    attributes: ['1.1'],
    sizeLimit: 1,
  });
  return searchEntries.length > 0;
}

/**
 * Delete group
 */
export async function deleteGroup(dn: string): Promise<void> {
  try {
    await withLdap(async (client) => {
      try {
        await client.del(dn);
      } catch (error) {
        // Only an answer of the server tells that nothing was deleted. It does not name this reason.
        if (typeof (error as { code?: unknown } | null)?.code !== 'number') throw error;
        if (!(await isPrimaryGroup(client, dn).catch(() => false))) throw error;
        throw new DirectoryError(
          'Accounts have this group as their primary group. Give them another primary group first',
          { cause: error, code: 'refused' },
        );
      }
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Add member to group
 */
export async function addMember(groupDn: string, memberDn: string): Promise<void> {
  try {
    await withLdap((client) => changeGroupMember(client, 'add', groupDn, memberDn));
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Remove member from group
 */
export async function removeMember(groupDn: string, memberDn: string): Promise<void> {
  try {
    await withLdap((client) => changeGroupMember(client, 'delete', groupDn, memberDn));
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get group members, in the order of the member attribute
 */
export async function getGroupMembers(groupDn: string): Promise<any[]> {
  try {
    const group = await getGroup(groupDn);
    if (group.member.length === 0) return [];

    const entries = await withLdap(async (client) => {
      const { searchEntries } = await client.search(process.env.LDAP_BASE_DN || LDAPSearchBases.groups, {
        filter: `(memberOf=${escapeLDAPFilter(group.dn)})`,
        scope: 'sub',
        attributes: ['cn', 'sAMAccountName', 'objectClass', 'displayName', 'mail'],
        paged: { pageSize: LDAPSearchLimits.serverPageSize },
      });
      return searchEntries.map(extractEntryData);
    }, { idempotent: true });

    const details = new Map<string, any>();
    for (const memberEntry of entries) {
      // Normalize objectClass checking to lowercase
      const objectClasses = [memberEntry.objectClass ?? []].flat().map((c: any) => String(c).toLowerCase());
      const isComputer = objectClasses.includes('computer');
      const isGroup = objectClasses.includes('group');
      const samAccountName = String(memberEntry.sAMAccountName ?? '');

      details.set(memberEntry.dn.toLowerCase(), {
        dn: memberEntry.dn,
        cn: memberEntry.cn,
        samAccountName,
        sAMAccountName: samAccountName,
        displayName: memberEntry.displayName || memberEntry.cn,
        mail: memberEntry.mail || '',
        type: isGroup ? 'group' : isComputer ? 'computer' : 'user',
      });
    }

    // A member that the search did not return, such as one from another domain, must stay visible.
    return group.member.map((dn) => details.get(dn.toLowerCase()) ?? {
      dn,
      cn: rdnValue(dn),
      samAccountName: '',
      sAMAccountName: '',
      displayName: rdnValue(dn),
      mail: '',
      type: 'unknown',
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}
