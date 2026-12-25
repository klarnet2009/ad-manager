/**
 * Computer Service
 * Handles all computer-related operations with Active Directory
 */

import { withLdap, countEntries, getCachedList } from '../ldap';
import { toDirectoryError, extractEntryData, escapeLDAPFilter, replaceAttribute, compareAndSetAttribute, withAccountFlags } from '../ldap/utils';
import { LDAPSearchBases } from '../config';
import { compareBy, readSortedPage } from './sorted-list';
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

  const search = params.search?.trim();
  if (search) {
    // The whole text in one attribute is found through its words already.
    for (const word of search.split(/\s+/)) {
      const part = escapeLDAPFilter(word);
      filters.push(`(|(cn=*${part}*)(name=*${part}*)(dNSHostName=*${part}*)(description=*${part}*)(sAMAccountName=*${part}*)(operatingSystem=*${part}*))`);
    }
  }

  if (params.operatingSystem) {
    const system = escapeLDAPFilter(params.operatingSystem);
    filters.push(`(operatingSystem=*${system}*)`);
    // Windows Server 2012 R2 and Windows 8.1 are other systems and choices of their own.
    if (/^Windows (Server )?\d+$/i.test(params.operatingSystem)) {
      filters.push(`(!(operatingSystem=*${system} R2*))`, `(!(operatingSystem=*${system}.*))`);
    }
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
const ComputerSortAttrs: Record<string, string> = {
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
  const { page, pageSize, sortBy = 'cn', sortOrder = 'asc' } = params;
  const field = (sortBy === 'lastLogon' ? 'lastLogonTimestamp' : sortBy) as keyof ADComputer;
  try {
    return await readSortedPage<ADComputer>({
      key: 'computers',
      searchBase: params.ou || LDAPSearchBases.computers,
      filter: buildComputerFilter(params),
      attributes: ComputerAttributes,
      parse: parseComputerEntry,
      sortAttribute: ComputerSortAttrs[sortBy],
      compare: compareBy((computer) => computer[field], (computer) => computer.cn),
      sortOrder,
      page,
      pageSize,
    });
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