/**
 * Group Service
 * Handles all group-related operations with Active Directory
 */

import { withLdap, countEntries, getCachedList, fetchProgressive } from '../ldap';
import { buildGroupFilter, parseGroupEntry, groupToLDAPAttributes, buildGroupDN, escapeLDAPFilter } from '../ldap/queries';
import { DirectoryError } from '../ldap/errors';
import { toDirectoryError, isValidGroupName, extractEntryData, replaceAttribute, changeGroupMember, readBackWarning } from '../ldap/utils';
import { DefaultGroupTypes, LDAPSearchBases, GroupAttributes, PaginationDefaults, LDAPSearchLimits } from '../config';
import { isDnInUserScope } from '../utils/dn-scope';
import { rdnValue } from '../utils/dn-helpers';
import type { ADGroup, CreateGroupInput, UpdateGroupInput, ListGroupsParams, PaginatedResponse } from '../types';
import { GroupType } from '../types';
import type { Client, Entry } from 'ldapts';

/** Server-sortable group sort keys. */
const ProgressiveGroupSortAttrs: Record<string, string> = {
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
  const {
    page = 1,
    pageSize = 20,
    sortBy = 'cn',
    sortOrder = 'asc',
    filter,
    groupType,
    search,
  } = params;

  const safePageSize = Math.min(
    Math.max(1, pageSize),
    PaginationDefaults.maxSearchResults
  );
  const safePage = Math.max(1, page);

  try {
    const searchBase = params.ou || LDAPSearchBases.groups;
    const searchFilter = buildGroupFilter({
      search: search || filter,
      groupType: (groupType === 'security' || groupType === 'distribution') ? groupType : undefined,
    });


    // Progressive server-sorted path (see user.service.listUsers).
    const sortAttr = ProgressiveGroupSortAttrs[sortBy];
    if (sortAttr) {
      try {
        const needed = safePage * safePageSize + 1;
        const { items, done } = await fetchProgressive<ADGroup>(
          `groups|${searchBase}|${searchFilter}|${sortAttr}|${sortOrder}`,
          needed,
          {
            searchBase,
            filter: searchFilter,
            attributes: GroupAttributes,
            sortAttribute: sortAttr,
            sortDescending: sortOrder === 'desc',
            parse: entry => parseGroupEntry(extractEntryData(entry)),
          },
        );
        const startIndex = (safePage - 1) * safePageSize;
        return {
          items: items.slice(startIndex, startIndex + safePageSize),
          total: items.length,
          page: safePage,
          pageSize: safePageSize,
          totalPages: done ? Math.ceil(items.length / safePageSize) : safePage + 1,
          totalIsEstimate: !done,
        };
      } catch (progressiveError) {
        const msg = progressiveError instanceof Error ? progressiveError.message : String(progressiveError);
        console.log(`[LDAP] Progressive group search unavailable (${msg}), falling back to full dump`);
      }
    }

    // Cached + coalesced full dump (see user.service.listUsers).
    const allGroups = await getCachedList(`groups:${searchBase}:${searchFilter}`, () =>
      withLdap(async (client) => {
        const { searchEntries } = await client.search(searchBase, {
          filter: searchFilter,
          scope: 'sub',
          attributes: GroupAttributes,
          paged: { pageSize: LDAPSearchLimits.serverPageSize },
          sizeLimit: LDAPSearchLimits.maxResults,
        });
        return searchEntries.map(entry => parseGroupEntry(extractEntryData(entry)));
      }, { idempotent: true }),
    );

    // Copy before sorting — the cached array is shared across requests.
    const groups = [...allGroups].sort((a, b) => {
      const aVal = String((a as unknown as Record<string, unknown>)[sortBy] ?? '');
      const bVal = String((b as unknown as Record<string, unknown>)[sortBy] ?? '');
      const comparison = aVal.localeCompare(bVal);
      return sortOrder === 'asc' ? comparison : -comparison;
    });

    const startIndex = (safePage - 1) * safePageSize;
    const endIndex = startIndex + safePageSize;
    const paginatedGroups = groups.slice(startIndex, endIndex);

    return {
      items: paginatedGroups,
      total: groups.length,
      page: safePage,
      pageSize: safePageSize,
      totalPages: Math.ceil(groups.length / safePageSize),
    };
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
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(dn, {
        scope: 'base',
        attributes: GroupAttributes,
      });

      if (searchEntries.length === 0) {
        throw new Error('Group not found');
      }

      return parseGroupWithAllMembers(client, searchEntries[0]);
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get group by samAccountName
 */
export async function getGroupBySamAccountName(samAccountName: string): Promise<ADGroup> {
  try {
    return await withLdap(async (client) => {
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
    const dn = buildGroupDN(input.samAccountName, searchBase);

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

/**
 * Delete group
 */
export async function deleteGroup(dn: string): Promise<void> {
  try {
    await withLdap(async (client) => {
      await client.del(dn);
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

/**
 * Get group's parent groups (memberOf)
 */
export async function getGroupMemberOf(groupDn: string): Promise<any[]> {
  try {
    const group = await getGroup(groupDn);
    const parentGroups: any[] = [];

    for (const parentDn of group.memberOf) {
      try {
        await withLdap(async (client) => {
          const { searchEntries } = await client.search(parentDn, {
            scope: 'base',
            attributes: ['dn', 'cn', 'samAccountName', 'groupType', 'description'],
          });

          if (searchEntries.length > 0) {
            const parentEntry = extractEntryData(searchEntries[0]);
            parentGroups.push({
              dn: parentEntry.dn,
              cn: parentEntry.cn,
              samAccountName: parentEntry.samAccountName,
              groupType: parseInt(parentEntry.groupType || '0', 10),
              description: parentEntry.description || '',
            });
          }
        }, { idempotent: true });
      } catch (error) {
        console.error(`Error fetching parent group ${parentDn}:`, error);
      }
    }

    return parentGroups;
  } catch (error) {
    throw toDirectoryError(error);
  }
}
