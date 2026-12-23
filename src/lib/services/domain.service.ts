/**
 * Domain Service
 * Handles domain-related operations
 */

import { withLdap, LdapConnectionManager } from '../ldap';
import { toDirectoryError, extractEntryData } from '../ldap/utils';
import { domainCache } from '../cache/memory-cache';

// Cache TTLs for domain-config-level reads that change very rarely.
const UPN_SUFFIXES_CACHE_KEY = 'upn-suffixes';
const UPN_SUFFIXES_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PASSWORD_POLICY_CACHE_KEY = 'domain-password-policy';
const PASSWORD_POLICY_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Domain default password policy returned by getPasswordPolicy().
 *
 * Note: this represents only the *domain default* password policy as stored on
 * the domain root object. It does NOT enumerate fine-grained password policy
 * objects (PSOs) under CN=Password Settings Container.
 */
export interface DomainPasswordPolicy {
  maxAgeDays: number | null;     // null if unlimited / never expires
  minAgeDays: number;
  minLength: number;
  historyLength: number;
}

/**
 * Convert an AD "Interval" attribute (e.g. maxPwdAge, minPwdAge) to days.
 *
 * These attributes are stored as NEGATIVE 64-bit signed integers expressing
 * 100-nanosecond intervals (Windows FILETIME duration). A value of 0 or
 * -9223372036854775808 (LLONG_MIN / 0x8000000000000000) means "never expires".
 *
 * 1 day = 86400 seconds = 864_000_000_000 (100-ns) intervals.
 */
function intervalToDays(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === null || raw === undefined || raw === '') return null;

  let big: bigint;
  try {
    big = typeof raw === 'bigint' ? raw : BigInt(String(raw));
  } catch {
    return null;
  }

  // 0 = no maximum / disabled.
  if (big === BigInt(0)) return null;
  // LLONG_MIN sentinel used by AD for "never expires".
  if (big === BigInt('-9223372036854775808')) return null;

  const abs = big < BigInt(0) ? -big : big;
  // Use Number for the final divide — days will comfortably fit.
  const days = Number(abs) / 864_000_000_000;
  return days;
}

/**
 * Fetch the domain default password policy from the directory root.
 * Returns maxAgeDays (or null if unlimited / not set). The minAgeDays,
 * minLength, historyLength are returned for future use.
 *
 * Note: this does NOT enumerate fine-grained password policy objects
 * (PSOs); only the domain-default policy.
 */
export async function getPasswordPolicy(): Promise<DomainPasswordPolicy> {
  // Serve from cache when warm: domain default policy changes very rarely.
  const cached = domainCache.get<DomainPasswordPolicy>(PASSWORD_POLICY_CACHE_KEY);
  if (cached) return cached;

  try {
    // Determine domain root DN. Match the fallback chain used elsewhere in
    // services (ou.service.ts, gpo.service.ts) — LDAP_BASE_DN, then
    // LDAP_SEARCH_BASE. If neither is set, fall back to RootDSE's
    // defaultNamingContext.
    let baseDn = process.env.LDAP_BASE_DN || process.env.LDAP_SEARCH_BASE || '';
    if (!baseDn) {
      const rootDSE = await getRootDSE();
      baseDn = rootDSE.defaultNamingContext || '';
    }
    if (!baseDn) {
      throw new Error('Unable to determine domain base DN for password policy lookup');
    }

    const policy = await LdapConnectionManager.getInstance().withLdap(async (client) => {
      const { searchEntries } = await client.search(baseDn, {
        scope: 'base',
        filter: '(objectClass=*)',
        attributes: ['maxPwdAge', 'minPwdAge', 'minPwdLength', 'pwdHistoryLength'],
      });

      if (searchEntries.length === 0) {
        throw new Error('Failed to read domain password policy');
      }

      const entry = extractEntryData(searchEntries[0]);

      const maxAgeDays = intervalToDays(entry.maxPwdAge);
      const minAgeDaysRaw = intervalToDays(entry.minPwdAge);

      const toInt = (v: unknown): number => {
        const raw = Array.isArray(v) ? v[0] : v;
        if (raw === null || raw === undefined || raw === '') return 0;
        const n = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
        return Number.isFinite(n) ? n : 0;
      };

      return {
        maxAgeDays: maxAgeDays === null ? null : Math.round(maxAgeDays),
        minAgeDays: minAgeDaysRaw === null ? 0 : Math.round(minAgeDaysRaw),
        minLength: toInt(entry.minPwdLength),
        historyLength: toInt(entry.pwdHistoryLength),
      };
    }, { idempotent: true });

    domainCache.set(PASSWORD_POLICY_CACHE_KEY, policy, PASSWORD_POLICY_TTL_MS);
    return policy;
  } catch (error) {
    throw toDirectoryError(error);
  }
}

/**
 * Domain max password age expressed for the
 * server-side "expiring passwords" filter.
 *
 *   - `maxAgeMs`: the domain default max password age in milliseconds. 0 when
 *     passwords never expire.
 *   - `neverExpires`: true when the domain policy disables expiry (maxPwdAge is
 *     0 or the LLONG_MIN sentinel) — callers must treat the expiring set as
 *     empty rather than computing a threshold.
 *
 * Reuses getPasswordPolicy() (which already reads + caches the domain maxPwdAge
 * and normalizes the "never expires" sentinels into maxAgeDays === null).
 */
export interface MaxPwdAge {
  maxAgeMs: number;
  neverExpires: boolean;
}

export async function getMaxPwdAge(): Promise<MaxPwdAge> {
  const policy = await getPasswordPolicy();
  if (policy.maxAgeDays === null || policy.maxAgeDays <= 0) {
    return { maxAgeMs: 0, neverExpires: true };
  }
  return { maxAgeMs: policy.maxAgeDays * 86_400_000, neverExpires: false };
}

/**
 * Get RootDSE
 */
export async function getRootDSE(): Promise<any> {
    try {
        return await withLdap(async (client) => {
            const { searchEntries } = await client.search('', {
                scope: 'base',
                filter: '(objectClass=*)',
                attributes: ['defaultNamingContext', 'configurationNamingContext', 'dsServiceName', 'dnsHostName'],
            });

            if (searchEntries.length === 0) {
                throw new Error('Failed to retrieve RootDSE');
            }

            return extractEntryData(searchEntries[0]);
        }, { idempotent: true });
    } catch (error) {
        throw toDirectoryError(error);
    }
}

/**
 * Get available UPN suffixes
 */
export async function getUPNSuffixes(): Promise<string[]> {
    // Serve from cache when warm: UPN suffixes (domain partitions)
    // change very rarely. Avoids a RootDSE + CN=Partitions search per user-
    // create-form load.
    const cached = domainCache.get<string[]>(UPN_SUFFIXES_CACHE_KEY);
    if (cached) return cached;

    try {
        const rootDSE = await getRootDSE();
        const configContext = rootDSE.configurationNamingContext;
        const defaultContext = rootDSE.defaultNamingContext;

        const defaultDomain = defaultContext
            .toLowerCase()
            .split(',')
            .map((part: string) => part.replace('dc=', ''))
            .join('.');

        const suffixes = new Set<string>();
        suffixes.add(defaultDomain);

        if (configContext) {
            await LdapConnectionManager.getInstance().withLdap(async (client) => {
                const partitionsDn = `CN=Partitions,${configContext}`;

                const { searchEntries } = await client.search(partitionsDn, {
                    scope: 'base',
                    filter: '(objectClass=*)',
                    attributes: ['uPNSuffixes'],
                });

                if (searchEntries.length > 0) {
                    const entry = extractEntryData(searchEntries[0]);
                    if (entry.uPNSuffixes) {
                        const customSuffixes = Array.isArray(entry.uPNSuffixes)
                            ? entry.uPNSuffixes
                            : [entry.uPNSuffixes];

                        customSuffixes.forEach((suffix: string) => suffixes.add(suffix));
                    }
                }
            }, { idempotent: true });
        }

        const result = Array.from(suffixes).sort();
        domainCache.set(UPN_SUFFIXES_CACHE_KEY, result, UPN_SUFFIXES_TTL_MS);
        return result;
    } catch (error) {
        console.error('Failed to get UPN suffixes:', error);

        const fallbackDn = process.env.LDAP_BASE_DN || process.env.LDAP_SEARCH_BASE;
        if (fallbackDn) {
            try {
                const fallbackDomain = fallbackDn
                    .toLowerCase()
                    .split(',')
                    .filter(part => part.trim().startsWith('dc='))
                    .map(part => part.trim().replace(/^dc=/i, ''))
                    .join('.');

                if (fallbackDomain) {
                    return [fallbackDomain];
                }
            } catch (e) {
                console.error('Failed to parse fallback DN:', e);
            }
        }

        return [];
    }
}