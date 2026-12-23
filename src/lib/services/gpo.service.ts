/**
 * GPO Service
 * Handles all Group Policy Object operations with Active Directory
 */

import { withLdap } from '../ldap';
import { DirectoryError } from '../ldap/errors';
import { toDirectoryError, extractEntryData, escapeLDAPFilter, replaceAttribute } from '../ldap/utils';
import { parseGPOEntry } from '../ldap/gpo-queries';
import { GPOAttributes, LDAPSearchBases, LDAPSearchLimits } from '../config/ldap.config';
import type { GPO, UpdateGPOInput } from '../types/gpo';
import type { Change } from 'ldapts';
import { logAuditEvent, type AuditAction } from './audit.service';

/**
 * Record a GPO mutation to the shared application audit log.
 *
 * Only mutations performed THROUGH this app are captured — changes made via
 * GPMC, PowerShell (Set-GPO), or other tooling never pass through here, so this
 * is an honest, useful subset rather than a complete GPO change history.
 *
 * A logging failure must NEVER break the underlying AD operation, so the call
 * is wrapped in try/catch.
 */
export async function recordGpoAudit(
  action: AuditAction,
  objectName: string,
  performedBy: string,
  options: { objectDn?: string; details?: string } = {}
): Promise<void> {
  try {
    await logAuditEvent(action, 'gpo', objectName, performedBy, options);
  } catch (err) {
    console.error('[GPO-AUDIT] log failed:', err);
  }
}

export async function getAllGPOs(): Promise<GPO[]> {
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(LDAPSearchBases.gpos, {
        filter: '(objectClass=groupPolicyContainer)',
        scope: 'sub',
        attributes: GPOAttributes,
        paged: { pageSize: LDAPSearchLimits.serverPageSize },
      });

      return searchEntries.map(entry => parseGPOEntry(extractEntryData(entry)));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Get a policy by its GUID, with or without braces. Display names are not
 * unique in AD, so a name is never accepted here: a write could hit another policy.
 */
export async function getGPOById(id: string): Promise<GPO> {
  try {
    return await withLdap(async (client) => {
      // The cn of a policy is its GUID in braces.
      const guid = escapeLDAPFilter(id.replace(/[{}]/g, ''));
      const filter = `(&(objectClass=groupPolicyContainer)(cn={${guid}}))`;

      const { searchEntries } = await client.search(LDAPSearchBases.gpos, {
        filter,
        scope: 'sub',
        attributes: GPOAttributes,
      });

      if (searchEntries.length === 0) {
        throw new DirectoryError('GPO not found');
      }

      return parseGPOEntry(extractEntryData(searchEntries[0]));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

export async function getGPOByDN(dn: string): Promise<GPO> {
  try {
    return await withLdap(async (client) => {
      const { searchEntries } = await client.search(dn, {
        scope: 'base',
        attributes: GPOAttributes,
      });

      if (searchEntries.length === 0) {
        throw new DirectoryError('GPO not found');
      }

      return parseGPOEntry(extractEntryData(searchEntries[0]));
    }, { idempotent: true });
  } catch (error) {
    throw toDirectoryError(error);
  }
}

export async function updateGPO(id: string, data: UpdateGPOInput, performedBy = 'System'): Promise<void> {
  try {
    const gpo = await getGPOById(id);

    const changes: Change[] = [];
    const changedFields: string[] = [];

    if (data.displayName !== undefined) {
      changes.push(replaceAttribute('displayName', data.displayName));
      changedFields.push('displayName');
    }

    if (data.description !== undefined) {
      changes.push(replaceAttribute('description', data.description));
      changedFields.push('description');
    }

    if (data.flags !== undefined) {
      changes.push(replaceAttribute('flags', String(data.flags)));
      changedFields.push('flags');
    }

    if (changes.length === 0) {
      return;
    }

    await withLdap(async (client) => {
      await client.modify(gpo.dn, changes);
    });

    await recordGpoAudit('gpo_modified', gpo.displayName || gpo.cn, performedBy, {
      objectDn: gpo.dn,
      details: `Updated: ${changedFields.join(', ')}`,
    });
  } catch (error) {
    throw toDirectoryError(error);
  }
}
