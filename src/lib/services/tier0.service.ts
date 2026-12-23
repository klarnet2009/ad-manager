/**
 * Tier-0 check: is this directory object one whose control gives control over
 * the domain, or over this app?
 *
 * Decided from directory data (SIDs, adminCount, nested membership, delegation
 * flags, the permissions of the domain root), never from
 * names, because built-in groups can be renamed or localized. Used to keep
 * non-admin roles away from privileged objects, so every doubt counts as Tier-0.
 *
 * One exception: when the bind account may not read the permissions of the
 * domain root, only the other checks decide, and the log has one warning. By
 * default every account in the domain may read them.
 */

import { Control, type Client, type Entry } from 'ldapts';
import { withLdap } from '../ldap/client';
import { getCachedList } from '../ldap/list-cache';
import { escapeLDAPFilter } from '../ldap/queries';
import { controllingSids, domainRootDn, sidToString } from '../ldap/utils';
import { isSameDn } from '../utils/dn-scope';
import { DEFAULT_ADMIN_GROUPS, isSid, parseGroupSetting } from '../utils/group-setting';

// Domain Admins, Domain Controllers, Cert Publishers, Schema Admins, Enterprise Admins, Group Policy
// Creator Owners, Read-only Domain Controllers, Key Admins, Enterprise Key Admins.
const PRIVILEGED_GROUP_RIDS = [512, 516, 517, 518, 519, 520, 521, 526, 527];
// Administrators, Account Operators, Server Operators, Print Operators, Backup Operators.
const PRIVILEGED_BUILTIN_SIDS = [544, 548, 549, 550, 551].map((rid) => `S-1-5-32-${rid}`);
// Built-in Administrator and krbtgt.
const PRIVILEGED_ACCOUNT_RIDS = [500, 502];
// SERVER_TRUST_ACCOUNT and PARTIAL_SECRETS_ACCOUNT (read-only domain controller).
const DOMAIN_CONTROLLER_FLAGS = 0x2000 | 0x4000000;
// TRUSTED_FOR_DELEGATION and TRUSTED_TO_AUTH_FOR_DELEGATION: the account can act as other people.
const DELEGATION_FLAGS = 0x80000 | 0x1000000;
// Domain Users, Domain Guests, Domain Computers; Users, Guests, Pre-Windows 2000 Compatible Access.
// They hold every account, so a right that they have says nothing about one member.
const BROAD_GROUP = /^S-1-5-(?:21-[\d-]+-(?:513|514|515)|32-(?:545|546|554))$/;
const IN_CHAIN = '1.2.840.113556.1.4.1941';

export async function isTier0Dn(dn: string): Promise<boolean> {
  try {
    const root = domainRootDn();
    // Checks that run at the same time share this read. It has its own withLdap
    // call, so that its failure does not cost each of them its connection.
    const domain = await getCachedList(`tier0:${root}`, () =>
      withLdap((client) => readDomainRoot(client, root), { idempotent: true })
    );
    return await withLdap((client) => checkTier0(client, dn, root, domain), { idempotent: true });
  } catch (error) {
    console.error('[TIER0] Check failed, so the object is treated as privileged:', error);
    return true;
  }
}

export function isDomainControllerAccount(userAccountControl: unknown): boolean {
  return (Number(userAccountControl) & DOMAIN_CONTROLLER_FLAGS) !== 0;
}

interface DomainRoot {
  domainSid: string;
  /** SIDs that control the domain through the permissions of its root object. */
  controllers: string[];
}

async function checkTier0(client: Client, dn: string, root: string, { domainSid, controllers }: DomainRoot): Promise<boolean> {
  const target = await readEntry(client, dn, [
    'objectSid',
    'sAMAccountName',
    'userPrincipalName',
    'primaryGroupID',
    'adminCount',
    'userAccountControl',
    'msDS-AllowedToDelegateTo',
  ]);
  if (!target) return true;
  if (Number(firstValue(target.adminCount) ?? 0) > 0) return true;
  if (isDomainControllerAccount(firstValue(target.userAccountControl))) return true;
  if (Number(firstValue(target.userAccountControl)) & DELEGATION_FLAGS) return true;
  if (firstValue(target['msDS-AllowedToDelegateTo']) !== undefined) return true;
  if (isBindAccount(target)) return true;

  const targetSid = sidOf(target);
  if (!targetSid || controllers.includes(targetSid)) return true;
  if (PRIVILEGED_ACCOUNT_RIDS.some((rid) => targetSid === `${domainSid}-${rid}`)) return true;

  const privilegedSids = [
    ...PRIVILEGED_GROUP_RIDS.map((rid) => `${domainSid}-${rid}`),
    ...PRIVILEGED_BUILTIN_SIDS,
    ...controllers,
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

async function readEntry(
  client: Client,
  dn: string,
  attributes: string[],
  control?: Control
): Promise<Entry | undefined> {
  const { searchEntries } = await client.search(
    dn,
    { scope: 'base', attributes, explicitBufferAttributes: ['objectSid', 'nTSecurityDescriptor'] },
    control
  );
  return searchEntries[0];
}

/** Asks for owner, group and DACL. The SACL would need a special privilege. */
class SdFlagsControl extends Control {
  constructor() {
    super('1.2.840.113556.1.4.801', { critical: true });
  }

  override writeControl(writer: Parameters<Control['writeControl']>[0]): void {
    // SEQUENCE { INTEGER 7 } as an OCTET STRING.
    writer.writeBuffer(Buffer.from('3003020107', 'hex'), 0x04);
  }
}

let warnedUnreadable = false;

async function readDomainRoot(client: Client, root: string): Promise<DomainRoot> {
  const entry = await readEntry(client, root, ['objectSid', 'nTSecurityDescriptor'], new SdFlagsControl());
  const domainSid = sidOf(entry);
  if (!domainSid) throw new Error('The domain root has no readable objectSid');

  const raw = entry?.nTSecurityDescriptor;
  const descriptor = Array.isArray(raw) ? raw[0] : raw;
  if (descriptor === undefined) {
    // AD leaves the attribute out when the bind account may not read permissions.
    // Failing here would block every operator, so the other checks have to do.
    if (!warnedUnreadable) {
      warnedUnreadable = true;
      console.warn(
        `[TIER0] The bind account cannot read the permissions of ${root}. Accounts whose rights come from them are not protected. Give the bind account "Read permissions" on the domain root.`
      );
    }
    return { domainSid, controllers: [] };
  }
  if (!Buffer.isBuffer(descriptor)) throw new Error('The permissions of the domain root are not binary');
  return { domainSid, controllers: controllingSids(descriptor).filter((sid) => !BROAD_GROUP.test(sid)) };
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
  return sidToString(sid);
}

/** The groups that give the admin role in this app, by DN, SID or name. */
function adminGroupFilter(): string {
  return parseGroupSetting(process.env.ADMIN_GROUPS, DEFAULT_ADMIN_GROUPS)
    .map((group) => {
      const value = escapeLDAPFilter(group);
      if (isSid(group)) return `(objectSid=${value})`;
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
