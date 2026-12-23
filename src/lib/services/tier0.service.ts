/**
 * Tier-0 check: is this directory object one whose control gives control over
 * the domain, or over this app?
 *
 * Decided from directory data (SIDs, adminCount, nested membership), never from
 * names, because built-in groups can be renamed or localized. Used to keep
 * non-admin roles away from privileged objects, so every doubt counts as Tier-0.
 */

import type { Client, Entry } from 'ldapts';
import { withLdap } from '../ldap/client';
import { escapeLDAPFilter } from '../ldap/queries';
import { isSameDn, parseDn } from '../utils/dn-scope';

// Domain Admins, Domain Controllers, Schema Admins, Enterprise Admins, Group Policy
// Creator Owners, Read-only Domain Controllers, Key Admins, Enterprise Key Admins.
const PRIVILEGED_GROUP_RIDS = [512, 516, 518, 519, 520, 521, 526, 527];
// Administrators, Account Operators, Server Operators, Print Operators, Backup Operators.
const PRIVILEGED_BUILTIN_SIDS = [544, 548, 549, 550, 551].map((rid) => `S-1-5-32-${rid}`);
// Built-in Administrator and krbtgt.
const PRIVILEGED_ACCOUNT_RIDS = [500, 502];
// SERVER_TRUST_ACCOUNT and PARTIAL_SECRETS_ACCOUNT (read-only domain controller).
const DOMAIN_CONTROLLER_FLAGS = 0x2000 | 0x4000000;
const IN_CHAIN = '1.2.840.113556.1.4.1941';

export async function isTier0Dn(dn: string): Promise<boolean> {
  try {
    return await withLdap((client) => checkTier0(client, dn), { idempotent: true });
  } catch (error) {
    console.error('[TIER0] Check failed, so the object is treated as privileged:', error);
    return true;
  }
}

export function isDomainControllerAccount(userAccountControl: unknown): boolean {
  return (Number(userAccountControl) & DOMAIN_CONTROLLER_FLAGS) !== 0;
}

async function checkTier0(client: Client, dn: string): Promise<boolean> {
  const target = await readEntry(client, dn, [
    'objectSid',
    'sAMAccountName',
    'userPrincipalName',
    'primaryGroupID',
    'adminCount',
    'userAccountControl',
  ]);
  if (!target) return true;
  if (Number(firstValue(target.adminCount) ?? 0) > 0) return true;
  if (isDomainControllerAccount(firstValue(target.userAccountControl))) return true;
  if (isBindAccount(target)) return true;

  const root = domainRootDn();
  const domainSid = sidOf(await readEntry(client, root, ['objectSid']));
  const targetSid = sidOf(target);
  if (!domainSid || !targetSid) return true;
  if (PRIVILEGED_ACCOUNT_RIDS.some((rid) => targetSid === `${domainSid}-${rid}`)) return true;

  const privilegedSids = [
    ...PRIVILEGED_GROUP_RIDS.map((rid) => `${domainSid}-${rid}`),
    ...PRIVILEGED_BUILTIN_SIDS,
  ];
  const { searchEntries: groups } = await client.search(root, {
    scope: 'sub',
    // DnsAdmins has no fixed RID, but its members can run code on domain controllers.
    filter: `(&(objectClass=group)(|${privilegedSids.map((sid) => `(objectSid=${sid})`).join('')}(sAMAccountName=DnsAdmins)${adminGroupFilter()}))`,
    attributes: ['objectSid'],
    explicitBufferAttributes: ['objectSid'],
  });
  const groupSids = new Set(groups.map(sidOf));
  // Domain Admins always exists. When it is missing, the answer cannot be trusted.
  if (!groupSids.has(`${domainSid}-512`)) return true;
  if (groupSids.has(targetSid)) return true;

  const memberOfPrivileged = `(|${groups.map((group) => `(memberOf:${IN_CHAIN}:=${escapeLDAPFilter(group.dn)})`).join('')})`;
  const nested = await client.search(dn, { scope: 'base', filter: memberOfPrivileged, attributes: ['1.1'] });
  if (nested.searchEntries.length > 0) return true;

  // The primary group is never part of memberOf.
  const primaryGroupId = firstValue(target.primaryGroupID);
  if (primaryGroupId === undefined) return false;
  const primarySid = `${domainSid}-${primaryGroupId}`;
  if (groupSids.has(primarySid)) return true;
  const viaPrimary = await client.search(root, {
    scope: 'sub',
    filter: `(&(objectSid=${escapeLDAPFilter(primarySid)})${memberOfPrivileged})`,
    attributes: ['1.1'],
  });
  return viaPrimary.searchEntries.length > 0;
}

async function readEntry(client: Client, dn: string, attributes: string[]): Promise<Entry | undefined> {
  const { searchEntries } = await client.search(dn, {
    scope: 'base',
    attributes,
    explicitBufferAttributes: ['objectSid'],
  });
  return searchEntries[0];
}

/** ldapts returns an empty array for a requested attribute that is absent. */
function firstValue(value: Entry[string] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first === undefined ? undefined : String(first);
}

function sidOf(entry: Entry | undefined): string | null {
  const raw = entry?.objectSid;
  const sid = Array.isArray(raw) ? raw[0] : raw;
  if (!Buffer.isBuffer(sid) || sid.length < 8 || sid.length !== 8 + sid[1] * 4) return null;
  const parts = [sid[0], sid.readUIntBE(2, 6)];
  for (let i = 0; i < sid[1]; i++) parts.push(sid.readUInt32LE(8 + i * 4));
  return `S-${parts.join('-')}`;
}

/** Built-in groups live outside LDAP_GROUPS_BASE, so always search the whole domain. */
function domainRootDn(): string {
  const domainParts = (parseDn(process.env.LDAP_BASE_DN ?? '') ?? []).filter((rdn) => rdn.type === 'dc');
  if (domainParts.length === 0) throw new Error('LDAP_BASE_DN has no domain part');
  return domainParts.map((rdn) => `DC=${rdn.value}`).join(',');
}

/** The groups that give the admin role in this app, by DN, SID or name. auth.service splits the setting the same way. */
function adminGroupFilter(): string {
  const setting = process.env.ADMIN_GROUPS?.trim() || 'Domain Admins,Enterprise Admins';
  return setting
    .split(setting.includes(';') ? ';' : /,(?!\s*(?:CN|OU|DC)=)/i)
    .map((group) => group.trim())
    .filter(Boolean)
    .map((group) => {
      const value = escapeLDAPFilter(group);
      if (/^S-1-[\d-]+$/i.test(group)) return `(objectSid=${value})`;
      return group.includes('=') ? `(distinguishedName=${value})` : `(cn=${value})(sAMAccountName=${value})`;
    })
    .join('');
}

/** Whoever controls the LDAP bind account has all the rights of this app. LDAP_BIND_DN may be a DN, a UPN or DOMAIN\name. */
function isBindAccount(target: Entry): boolean {
  const bind = (process.env.LDAP_BIND_DN ?? '').trim();
  if (isSameDn(bind, target.dn)) return true;
  const name = bind.slice(bind.lastIndexOf('\\') + 1).toLowerCase();
  if (!name || name.includes('=')) return false;
  return (
    firstValue(target.userPrincipalName)?.toLowerCase() === name ||
    firstValue(target.sAMAccountName)?.toLowerCase() === name.split('@')[0]
  );
}
