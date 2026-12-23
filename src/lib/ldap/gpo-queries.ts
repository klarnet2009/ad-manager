/**
 * LDAP GPO Query Functions
 */

import { Client } from 'ldapts';
import { escapeLDAPFilter } from './queries';
import { GPOAttributes, GPOObjectClass, LDAPSearchBases } from '../config/ldap.config';
import { parseExtensionNames } from '../config/gpo-cse';
import { parseAdTime } from '../utils/ad-time';
import type { GPO, GPOFlags } from '../types/gpo';

/**
 * Ensure string value from LDAP attribute
 */
function ensureString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  if (Array.isArray(value)) return value[0]?.toString?.() || '';
  return String(value);
}

/**
 * Parse GPO flags from version number
 * The versionNumber stores both computer and user version in upper and lower 16 bits
 */
function extractVersions(versionNumber: number): { machineVersion: number; userVersion: number } {
  const machineVersion = (versionNumber >> 16) & 0xFFFF;
  const userVersion = versionNumber & 0xFFFF;
  return { machineVersion, userVersion };
}

/**
 * Extract domain from GPO DN
 */
function extractDomain(dn: string): string {
  const parts = dn.split(',');
  const domainParts: string[] = [];

  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.toLowerCase().startsWith('dc=')) {
      domainParts.push(trimmed.slice(3));
    } else {
      break;
    }
  }

  return domainParts.join('.');
}

/**
 * Parse LDAP entry to GPO object
 */
export function parseGPOEntry(entry: Record<string, unknown>): GPO {
  const versionNumber = parseInt(ensureString(entry.versionNumber) || '0', 10);
  const flags = parseInt(ensureString(entry.flags) || '0', 10) as GPOFlags;
  const { machineVersion, userVersion } = extractVersions(versionNumber);
  const path = ensureString(entry.gPCFileSysPath);
  const dn = ensureString(entry.dn);
  const domain = extractDomain(dn);

  // Resolve which setting categories the GPO configures from its CSE GUIDs
  // (read entirely from LDAP; no SYSVOL access required).
  const machineSettings = parseExtensionNames(ensureString(entry.gPCMachineExtensionNames));
  const userSettings = parseExtensionNames(ensureString(entry.gPCUserExtensionNames));
  const settingsCategories = Array.from(
    new Set([...machineSettings, ...userSettings])
  ).sort((a, b) => a.localeCompare(b));

  return {
    dn,
    id: ensureString(entry.cn),
    cn: ensureString(entry.cn),
    displayName: ensureString(entry.displayName),
    description: ensureString(entry.description),
    domain,
    path,
    version: versionNumber,
    machineVersion,
    userVersion,
    flags,
    functionalityVersion: parseInt(ensureString(entry.functionalityVersion) || '0', 10),
    machineSettings,
    userSettings,
    settingsCategories,
    createdAt: parseAdTime(entry.whenCreated),
    modifiedAt: parseAdTime(entry.whenChanged),
  };
}

/**
 * Get all GPOs in the domain
 */
export async function getAllGPOs(client: Client): Promise<GPO[]> {
  const searchBase = LDAPSearchBases.gpos;

  if (!searchBase || searchBase.includes('${')) {
    throw new Error('GPO search base not configured. Set LDAP_GPOS_BASE or LDAP_SEARCH_BASE environment variable.');
  }

  const filter = `(objectClass=${GPOObjectClass})`;

  const { searchEntries } = await client.search(searchBase, {
    scope: 'sub',
    filter,
    attributes: GPOAttributes,
    sizeLimit: 1000,
    timeLimit: 60,
  });

  return searchEntries.map((entry) => parseGPOEntry(entry as Record<string, unknown>));
}

/**
 * Get GPO by its GUID (objectGUID)
 */
export async function getGPOById(client: Client, guid: string): Promise<GPO | null> {
  const searchBase = LDAPSearchBases.gpos;

  if (!searchBase || searchBase.includes('${')) {
    throw new Error('GPO search base not configured. Set LDAP_GPOS_BASE or LDAP_SEARCH_BASE environment variable.');
  }

  const escapedGuid = escapeLDAPFilter(guid);
  const filter = `(&(objectClass=${GPOObjectClass})(objectGUID=${escapedGuid}))`;

  const { searchEntries } = await client.search(searchBase, {
    scope: 'sub',
    filter,
    attributes: GPOAttributes,
    sizeLimit: 1,
    timeLimit: 30,
  });

  if (searchEntries.length === 0) {
    return null;
  }

  return parseGPOEntry(searchEntries[0] as Record<string, unknown>);
}

/**
 * Get GPOs by name (CN or displayName)
 */
export async function getGPOsByName(client: Client, name: string): Promise<GPO[]> {
  const searchBase = LDAPSearchBases.gpos;

  if (!searchBase || searchBase.includes('${')) {
    throw new Error('GPO search base not configured. Set LDAP_GPOS_BASE or LDAP_SEARCH_BASE environment variable.');
  }

  const escapedName = escapeLDAPFilter(name);
  const filter = `(&(objectClass=${GPOObjectClass})(|(cn=*${escapedName}*)(displayName=*${escapedName}*)))`;

  const { searchEntries } = await client.search(searchBase, {
    scope: 'sub',
    filter,
    attributes: GPOAttributes,
    sizeLimit: 100,
    timeLimit: 30,
  });

  return searchEntries.map((entry) => parseGPOEntry(entry as Record<string, unknown>));
}
