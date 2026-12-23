/**
 * Search Service
 * Handles advanced search operations in Active Directory
 */

import { withLdap } from '../ldap';
import { toDirectoryError, escapeLDAPFilter, extractEntryData } from '../ldap/utils';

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
    throw toDirectoryError(error);
  }
}
