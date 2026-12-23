/**
 * Search Service
 * Handles advanced search operations in Active Directory
 */

import { withLdap } from '../ldap';
import { toDirectoryError, escapeLDAPFilter, extractEntryData } from '../ldap/utils';
import { buildUserSearchClause, buildGroupSearchClause } from '../ldap/queries';
import { UserAttributes, GroupAttributes, LDAPSearchLimits } from '../config';
import type { SearchFilters } from '../types';

export interface LDAPFilterCondition {
  field: string;
  operator: 'eq' | 'ne' | 'contains' | 'startsWith' | 'endsWith' | 'notContains' | 'gt' | 'lt' | 'pres' | 'approx';
  value?: string;
}

export interface LDAPFilterGroup {
  conjunction: 'and' | 'or';
  conditions: (LDAPFilterCondition | LDAPFilterGroup)[];
  negation?: boolean;
}

export type LDAPFilter = LDAPFilterCondition | LDAPFilterGroup;

function conditionToLDAP(condition: LDAPFilterCondition): string {
  if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(condition.field)) {
    throw new Error('Unsupported LDAP attribute name');
  }
  const escaped = escapeLDAPFilter(condition.value ?? '');
  const field = condition.field;
  const op = condition.operator;
  switch (op) {
    case 'eq': return `(${field}=${escaped})`;
    case 'ne': return `(!(${field}=${escaped}))`;
    case 'contains': return `(${field}=*${escaped}*)`;
    case 'startsWith': return `(${field}=${escaped}*)`;
    case 'endsWith': return `(${field}=*${escaped})`;
    case 'notContains': return `(!(${field}=*${escaped}*))`;
    case 'gt': return `(${field}>=${escaped})`;
    case 'lt': return `(${field}<=${escaped})`;
    case 'pres': return `(${field}=*)`;
    case 'approx': return `(${field}~=${escaped})`;
  }
}

function buildLDAPFilterExpr(filter: LDAPFilter): string {
  if ('operator' in filter) {
    return conditionToLDAP(filter);
  }

  const conjunction = filter.conjunction === 'and' ? '&' : '|';
  const inner = filter.conditions.map(c => buildLDAPFilterExpr(c)).join('');

  if (filter.negation) {
    return `(!(${conjunction}${inner}))`;
  }
  return `(${conjunction}${inner})`;
}

export function buildLDAPFilter(group: LDAPFilterGroup): string {
  return buildLDAPFilterExpr(group);
}

export function parseSimpleFilter(query: string): LDAPFilterGroup {
  const conditions: LDAPFilterCondition[] = [];
  const parts = query.split(/\s+AND\s+/i);

  for (const part of parts) {
    const match = part.match(/^(!?)\s*(\w+)\s*:\s*(.*)$/);
    if (match) {
      const [, neg, field, value] = match;
      const cleanValue = value.replace(/^\*|\*$/g, '');
      let op: LDAPFilterCondition['operator'] = 'contains';

      if (value.startsWith('*') && value.endsWith('*')) {
        op = neg ? 'notContains' : 'contains';
      } else if (value.startsWith('*')) {
        op = 'endsWith';
      } else if (value.endsWith('*')) {
        op = 'startsWith';
      } else if (neg) {
        op = 'ne';
      } else {
        op = 'eq';
      }

      conditions.push({ field, operator: op, value: cleanValue });
    }
  }

  return { conjunction: 'and', conditions };
}

/**
 * Search users with advanced filters
 */
export async function searchUsers(filters: SearchFilters): Promise<any[]> {
  try {
    return await withLdap(async (client) => {
      const searchBase = process.env.LDAP_SEARCH_BASE || '';
      const conditions: string[] = ['(objectClass=user)', '(!(objectClass=computer))'];

      if (filters.search) {
        const searchClause = buildUserSearchClause(filters.search);
        if (searchClause) {
          conditions.push(searchClause);
        }
      }

      // Escape per RFC 4515.
      if (filters.department) {
        conditions.push(`(department=${escapeLDAPFilter(filters.department)})`);
      }

      if (filters.title) {
        conditions.push(`(title=${escapeLDAPFilter(filters.title)})`);
      }

      if (filters.company) {
        conditions.push(`(company=${escapeLDAPFilter(filters.company)})`);
      }

      if (filters.enabled !== undefined) {
        if (filters.enabled) {
          conditions.push('(!(userAccountControl:1.2.840.113556.1.4.803:=2))');
        } else {
          conditions.push('(userAccountControl:1.2.840.113556.1.4.803:=2)');
        }
      }

      const searchFilter = `(&${conditions.join('')})`;

      const { searchEntries } = await client.search(searchBase, {
        filter: searchFilter,
        scope: 'sub',
        attributes: UserAttributes,
        sizeLimit: 1000,
      });

      return searchEntries.map(entry => extractEntryData(entry));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Search groups with advanced filters
 */
export async function searchGroups(filters: SearchFilters): Promise<any[]> {
  try {
    return await withLdap(async (client) => {
      const searchBase = process.env.LDAP_SEARCH_BASE || '';
      const conditions: string[] = ['(objectClass=group)'];

      if (filters.search) {
        const searchClause = buildGroupSearchClause(filters.search);
        if (searchClause) {
          conditions.push(searchClause);
        }
      }

      if (filters.groupType === 'security') {
        conditions.push('(groupType:1.2.840.113556.1.4.803:=2147483648)');
      } else if (filters.groupType === 'distribution') {
        conditions.push('(!(groupType:1.2.840.113556.1.4.803:=2147483648))');
      }

      if (filters.groupScope === 'global') {
        conditions.push('(groupType:1.2.840.113556.1.4.803:=2)');
      } else if (filters.groupScope === 'domain_local') {
        conditions.push('(groupType:1.2.840.113556.1.4.803:=4)');
      } else if (filters.groupScope === 'universal') {
        conditions.push('(groupType:1.2.840.113556.1.4.803:=8)');
      }

      const searchFilter = `(&${conditions.join('')})`;

      const { searchEntries } = await client.search(searchBase, {
        filter: searchFilter,
        scope: 'sub',
        attributes: GroupAttributes,
        sizeLimit: 1000,
      });

      return searchEntries.map(entry => extractEntryData(entry));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Allow-list of attribute names that may be queried via `getUniqueValues`.
 * Only these attributes may be queried, so that a caller cannot read arbitrary
 * AD attributes (e.g. `unicodePwd`, `objectSid`).
 */
const UNIQUE_VALUE_ALLOWED_ATTRIBUTES = new Set([
  'department',
  'title',
  'company',
  'l',
  'co',
  'st',
]);

const UNIQUE_VALUE_ALLOWED_OBJECT_CLASSES = new Set([
  'user',
  'group',
  'organizationalUnit',
]);

/**
 * Get unique values for a specific attribute (for filter dropdowns).
 * Attribute and objectClass are restricted to a documented allow-list.
 */
export async function getUniqueValues(attribute: string, objectClass: string): Promise<string[]> {
  if (!UNIQUE_VALUE_ALLOWED_ATTRIBUTES.has(attribute)) {
    throw new Error('Unsupported attribute');
  }
  if (!UNIQUE_VALUE_ALLOWED_OBJECT_CLASSES.has(objectClass)) {
    throw new Error('Unsupported objectClass');
  }
  try {
    return await withLdap(async (client) => {
      const searchBase = process.env.LDAP_SEARCH_BASE || '';
      // Defense-in-depth: objectClass is on an allow-list, and it is escaped
      // too in case the list grows.
      const searchFilter = `(objectClass=${escapeLDAPFilter(objectClass)})`;

      const { searchEntries } = await client.search(searchBase, {
        filter: searchFilter,
        scope: 'sub',
        attributes: [attribute],
        paged: { pageSize: LDAPSearchLimits.serverPageSize },
      });

      const values = new Set<string>();

      for (const entry of searchEntries) {
        const entryData = extractEntryData(entry);
        const value = entryData[attribute];
        if (value) {
          if (Array.isArray(value)) {
            value.forEach(v => v && values.add(v));
          } else {
            values.add(value);
          }
        }
      }

      return Array.from(values).sort();
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get all departments
 */
export async function getDepartments(): Promise<string[]> {
  return getUniqueValues('department', 'user');
}

/**
 * Get all companies
 */
export async function getCompanies(): Promise<string[]> {
  return getUniqueValues('company', 'user');
}

/**
 * Get all titles
 */
export async function getTitles(): Promise<string[]> {
  return getUniqueValues('title', 'user');
}

/**
 * Resolve a list of DNs to simple entry objects
 * Designed to resolve both Users and Computers (and any other directory object with a DN)
 */
export async function resolveDNs(dns: string[]): Promise<any[]> {
  if (!dns || dns.length === 0) return [];

  try {
    return await withLdap(async (client) => {
      const searchBase = process.env.LDAP_SEARCH_BASE || '';

      const validDns = dns.filter(dn => dn && typeof dn === 'string');
      if (validDns.length === 0) return [];

      const conditions = validDns.map(dn => `(distinguishedName=${escapeLDAPFilter(dn)})`);
      const searchFilter = `(|${conditions.join('')})`;

      const { searchEntries } = await client.search(searchBase, {
        filter: searchFilter,
        scope: 'sub',
        attributes: ['dn', 'cn', 'displayName', 'sAMAccountName', 'samAccountName', 'mail', 'objectClass'],
      });

      return searchEntries.map((entry: any) => {
        const data = extractEntryData(entry);
        
        // Normalize objectClass checking to lowercase
        const rawObjectClass = data.objectClass || [];
        const objectClasses = (Array.isArray(rawObjectClass) ? rawObjectClass : [rawObjectClass])
          .map((c: any) => typeof c === 'string' ? c.toLowerCase() : '');
        
        const isComputer = objectClasses.includes('computer');
        const isGroup = objectClasses.includes('group');
        const isUser = objectClasses.includes('user') && !isComputer;

        let type = 'user';
        if (isComputer) {
          type = 'computer';
        } else if (isGroup) {
          type = 'group';
        } else if (isUser) {
          type = 'user';
        }

        // Normalize samAccountName/sAMAccountName
        let samAccountNameValue = '';
        for (const [key, value] of Object.entries(data)) {
          if (key.toLowerCase() === 'samaccountname') {
            samAccountNameValue = String(value);
            break;
          }
        }

        return {
          ...data,
          sAMAccountName: samAccountNameValue,
          samAccountName: samAccountNameValue,
          type
        };
      });
    }, { idempotent: true });
  } catch (error) {
    console.error('Error fetching objects by DNs:', error);
    return [];
  }
}
