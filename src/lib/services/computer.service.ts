/**
 * Computer Service
 * Handles all computer-related operations with Active Directory
 */

import { withLdap, countEntries, getCachedList, fetchProgressive } from '../ldap';
import { toDirectoryError, extractEntryData, escapeLDAPFilter, replaceAttribute, compareAndSetAttribute, withAccountFlags } from '../ldap/utils';
import { LDAPSearchBases, PaginationDefaults, LDAPSearchLimits } from '../config';
import { isDnInUserScope } from '../utils/dn-scope';
import { rdnValueEscaped } from '../utils/dn-helpers';
import { parseAdTime } from '../utils/ad-time';
import type { PaginatedResponse } from '../types';
import type { Change } from 'ldapts';

export interface ADComputer {
  dn: string;
  cn: string;
  name: string;
  samAccountName: string;
  dNSHostName?: string;
  operatingSystem?: string;
  operatingSystemVersion?: string;
  operatingSystemServicePack?: string;
  description?: string;
  location?: string;
  managedBy?: string;
  memberOf: string[];
  enabled: boolean;
  lastLogonTimestamp?: Date;
  whenCreated?: Date;
  whenChanged?: Date;
  userAccountControl: number;
}

/** The three kinds that `toComputerRow` in types/dto.ts tells apart, by the same rule. */
export type ComputerKind = 'dc' | 'server' | 'workstation';

export interface ListComputersParams {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  search?: string;
  enabled?: boolean;
  operatingSystem?: string;
  kind?: ComputerKind;
  filter?: string;
  ou?: string;
}

const ComputerAttributes = [
  'dn',
  'cn',
  'name',
  'sAMAccountName',
  'dNSHostName',
  'operatingSystem',
  'operatingSystemVersion',
  'operatingSystemServicePack',
  'description',
  'location',
  'managedBy',
  'memberOf',
  'userAccountControl',
  'lastLogonTimestamp',
  'whenCreated',
  'whenChanged',
];

/**
 * Parse computer entry from LDAP
 */
export function parseComputerEntry(entry: any): ADComputer {
  const getString = (val: any): string => {
    if (Array.isArray(val)) return String(val[0] || '');
    return String(val || '');
  };

  const uac = parseInt(getString(entry.userAccountControl) || '0', 10);
  const ACCOUNTDISABLE = 0x0002;

  let lastLogon: Date | undefined;
  const lastLogonVal = getString(entry.lastLogonTimestamp);
  if (lastLogonVal) {
    try {
      lastLogon = new Date(parseInt(lastLogonVal) / 10000 - 11644473600000);
    } catch { }
  }

  return {
    dn: getString(entry.dn),
    cn: getString(entry.cn),
    name: getString(entry.name || entry.cn),
    samAccountName: getString(entry.sAMAccountName),
    dNSHostName: getString(entry.dNSHostName),
    operatingSystem: getString(entry.operatingSystem),
    operatingSystemVersion: getString(entry.operatingSystemVersion),
    operatingSystemServicePack: getString(entry.operatingSystemServicePack),
    description: getString(entry.description),
    location: getString(entry.location),
    managedBy: getString(entry.managedBy),
    memberOf: Array.isArray(entry.memberOf) ? entry.memberOf.map(String) : entry.memberOf ? [String(entry.memberOf)] : [],
    enabled: !(uac & ACCOUNTDISABLE),
    lastLogonTimestamp: lastLogon,
    whenCreated: parseAdTime(getString(entry.whenCreated)) ?? undefined,
    whenChanged: parseAdTime(getString(entry.whenChanged)) ?? undefined,
    userAccountControl: uac,
  };
}

// SERVER_TRUST_ACCOUNT or PARTIAL_SECRETS_ACCOUNT, by the rule "any of these bits".
const DOMAIN_CONTROLLER_FLAGS = 0x2000 | 0x4000000;
const IS_DC = `(userAccountControl:1.2.840.113556.1.4.804:=${DOMAIN_CONTROLLER_FLAGS})`;
const KIND_FILTERS: Record<ComputerKind, string> = {
  dc: IS_DC,
  server: `(!${IS_DC})(operatingSystem=*server*)`,
  // Also an account that no computer has joined with yet: it has no operating system.
  workstation: `(!${IS_DC})(|(!(operatingSystem=*))(!(operatingSystem=*server*)))`,
};

/**
 * Build LDAP filter for computers
 */
function buildComputerFilter(params: ListComputersParams): string {
  const filters: string[] = ['(objectClass=computer)'];

  if (params.search) {
    const trimmed = params.search.trim();
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    if (tokens.length === 1) {
      const searchTerm = escapeLDAPFilter(tokens[0]);
      filters.push(`(|(cn=*${searchTerm}*)(name=*${searchTerm}*)(dNSHostName=*${searchTerm}*)(description=*${searchTerm}*)(samAccountName=*${searchTerm}*))`);
    } else if (tokens.length > 1) {
      const escapedFull = escapeLDAPFilter(trimmed);
      const tokenClauses = tokens.map((t) => {
        const escaped = escapeLDAPFilter(t);
        return `(|(cn=*${escaped}*)(name=*${escaped}*)(dNSHostName=*${escaped}*)(description=*${escaped}*)(samAccountName=*${escaped}*))`;
      });
      filters.push(`(|(&${tokenClauses.join('')})(|(dNSHostName=*${escapedFull}*)(description=*${escapedFull}*)))`);
    }
  }

  if (params.operatingSystem) {
    filters.push(`(operatingSystem=*${escapeLDAPFilter(params.operatingSystem)}*)`);
  }

  if (params.kind) filters.push(KIND_FILTERS[params.kind]);

  if (params.enabled !== undefined) {
    if (params.enabled) {
      filters.push('(!(userAccountControl:1.2.840.113556.1.4.803:=2))');
    } else {
      filters.push('(userAccountControl:1.2.840.113556.1.4.803:=2)');
    }
  }

  if (params.filter) {
    const trimmed = params.filter.trim();
    // Validate that the custom filter is balanced and only contains valid LDAP filter characters
    if (/^\([a-zA-Z0-9:=!&|*~<>. _-]+\)$/.test(trimmed)) {
      filters.push(trimmed);
    }
  }

  return `(&${filters.join('')})`;
}

/** Server-sortable computer sort keys. */
const ProgressiveComputerSortAttrs: Record<string, string> = {
  cn: 'cn',
  name: 'name',
  samAccountName: 'sAMAccountName',
  dNSHostName: 'dNSHostName',
  operatingSystem: 'operatingSystem',
  description: 'description',
  lastLogon: 'lastLogonTimestamp',
  whenCreated: 'whenCreated',
};

/**
 * List computers with pagination and filters
 */
export async function listComputers(params: ListComputersParams = {}): Promise<PaginatedResponse<ADComputer>> {
  const {
    page = 1,
    pageSize = 20,
    sortBy = 'cn',
    sortOrder = 'asc',
  } = params;

  const safePageSize = Math.min(
    Math.max(1, pageSize),
    PaginationDefaults.maxSearchResults
  );
  const safePage = Math.max(1, page);

  try {
    const searchBase = params.ou || LDAPSearchBases.computers;
    const searchFilter = buildComputerFilter(params);

    // Progressive server-sorted path (see user.service.listUsers).
    const sortAttr = ProgressiveComputerSortAttrs[sortBy];
    if (sortAttr) {
      try {
        const needed = safePage * safePageSize + 1;
        const { items, done, limited } = await fetchProgressive<ADComputer>(
          `computers|${searchBase}|${searchFilter}|${sortAttr}|${sortOrder}`,
          needed,
          {
            searchBase,
            filter: searchFilter,
            attributes: ComputerAttributes,
            sortAttribute: sortAttr,
            sortDescending: sortOrder === 'desc',
            parse: entry => parseComputerEntry(extractEntryData(entry)),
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
          ...(limited && { limited }),
        };
      } catch (progressiveError) {
        const msg = progressiveError instanceof Error ? progressiveError.message : String(progressiveError);
        console.log(`[LDAP] Progressive computer search unavailable (${msg}), falling back to full dump`);
      }
    }

    // Cached + coalesced full dump (see user.service.listUsers).
    const allComputers = await getCachedList(`computers:${searchBase}:${searchFilter}`, () =>
      withLdap(async (client) => {
        const { searchEntries } = await client.search(searchBase, {
          filter: searchFilter,
          scope: 'sub',
          attributes: ComputerAttributes,
          paged: { pageSize: LDAPSearchLimits.serverPageSize },
          sizeLimit: LDAPSearchLimits.maxResults,
        });
        return searchEntries.map(entry => parseComputerEntry(extractEntryData(entry)));
      }, { idempotent: true }),
    );

    // Copy before sorting — the cached array is shared across requests.
    const computers = [...allComputers].sort((a, b) => {
      const aVal = (a as unknown as Record<string, unknown>)[sortBy] || '';
      const bVal = (b as unknown as Record<string, unknown>)[sortBy] || '';
      const comparison = String(aVal).localeCompare(String(bVal));
      return sortOrder === 'asc' ? comparison : -comparison;
    });


    const startIndex = (safePage - 1) * safePageSize;
    const endIndex = startIndex + safePageSize;
    const paginatedComputers = computers.slice(startIndex, endIndex);

    return {
      items: paginatedComputers,
      total: computers.length,
      page: safePage,
      pageSize: safePageSize,
      totalPages: Math.ceil(computers.length / safePageSize),
      ...(computers.length >= LDAPSearchLimits.maxResults && { limited: true }),
    };
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Count computers without loading entries (dashboard stats).
 */
export async function countComputers(): Promise<number> {
  const searchBase = LDAPSearchBases.computers;
  const searchFilter = buildComputerFilter({});
  try {
    return await getCachedList(`count:computers:${searchBase}`, () => countEntries(searchBase, searchFilter));
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get computer by DN
 */
export async function getComputer(dn: string): Promise<ADComputer> {
  // Refuse DNs outside the configured base / inside AD-internal
  // partitions (Configuration, Schema, System) before issuing the LDAP search.
  if (!isDnInUserScope(dn)) {
    throw new Error('Computer not in scope');
  }
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(dn, {
        scope: 'base',
        attributes: ComputerAttributes,
      });

      if (searchEntries.length === 0) {
        throw new Error('Computer not found');
      }

      return parseComputerEntry(extractEntryData(searchEntries[0]));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

async function setComputerEnabled(dn: string, enabled: boolean): Promise<void> {
  if (!isDnInUserScope(dn)) {
    throw new Error('Computer not in scope');
  }
  try {
    await withLdap((client, signal) =>
      compareAndSetAttribute(client, dn, 'userAccountControl', (uac) => withAccountFlags(uac, { enabled }), [], signal)
    );
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Enable computer account
 */
export async function enableComputer(dn: string): Promise<void> {
  await setComputerEnabled(dn, true);
}

/**
 * Disable computer account
 */
export async function disableComputer(dn: string): Promise<void> {
  await setComputerEnabled(dn, false);
}

/**
 * Update computer attributes
 */
export async function updateComputer(dn: string, attributes: Partial<ADComputer>): Promise<void> {
  try {
    await withLdap(async (client) => {
      const changes: Change[] = [];
      if (attributes.description !== undefined) {
        changes.push(replaceAttribute('description', attributes.description));
      }
      if (attributes.location !== undefined) {
        changes.push(replaceAttribute('location', attributes.location));
      }
      if (attributes.managedBy !== undefined) {
        changes.push(replaceAttribute('managedBy', attributes.managedBy));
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
 * Delete computer
 */
export async function deleteComputer(dn: string): Promise<void> {
  try {
    await withLdap(async (client) => {
      await client.del(dn);
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Move computer to different OU. Returns the new DN.
 */
export async function moveComputer(dn: string, newParentDn: string): Promise<string> {
  // Validate both source and target DNs sit under the
  // configured base and outside AD-internal partitions before issuing
  // modifyDN — otherwise a caller could relocate an account into the
  // Configuration partition.
  if (!isDnInUserScope(dn)) {
    throw new Error('Computer not in scope');
  }
  if (!isDnInUserScope(newParentDn)) {
    throw new Error('Target parent DN not in scope');
  }
  try {
    // The leading RDN value stays in its RFC 4514 escaped form. A DN in scope
    // always has one.
    const newDn = `CN=${rdnValueEscaped(dn)},${newParentDn}`;
    await withLdap(async (client) => {
      await client.modifyDN(dn, newDn);
    });
    return newDn;
  } catch (error) {
    throw toDirectoryError(error);
  }
}