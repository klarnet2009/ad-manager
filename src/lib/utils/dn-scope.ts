/**
 * DN-scoping primitives shared between input validation (Zod schemas)
 * and the service layer (DN handlers).
 *
 * The directory base DN comes from `LDAP_BASE_DN` env. Any DN that originates
 * from an HTTP request body or path parameter MUST live under that base
 * before we operate on it — otherwise an authenticated caller can traverse
 * to `CN=Configuration,DC=…` (schema partition), `CN=Schema,…`, or even a
 * sibling forest, bypassing the intended tenancy scope.
 */

export interface ParsedRdn {
  type: string;
  /** Folded for scope checks: look-alike spellings of a container name count as that container. */
  value: string;
  /** Only unescaped and lowercased, for deciding that two DNs are the same object. */
  name: string;
}

export const MAX_DN_LENGTH = 2048;

const RDN_TYPES = new Set(['cn', 'ou', 'dc', 'o', 'c', 'l', 'uid']);

/**
 * Parse a DN (RFC 4514) into folded RDNs, leaf first, or null when it is not a
 * plain DN. OID types, `#hex` values, quoted values and multi-valued RDNs are
 * legal LDAP, but AD never returns them and they would hide a container name
 * from the scope check, so they are refused.
 *
 * The length is checked here because a zod schema still runs its refinements
 * after its own max() has failed.
 */
export function parseDn(dn: string): ParsedRdn[] | null {
  if (!dn || dn.length > MAX_DN_LENGTH || /[\u0000-\u001f\u007f\u2028\u2029]/.test(dn)) return null;
  const rdns: ParsedRdn[] = [];
  for (const part of dn.match(/(?:\\.|[^\\,])+|,(?=,|$)|^,|\\$/g) ?? []) {
    const match = /^\s*([a-z]+)\s*=\s*([^\s#].*)$/i.exec(part);
    if (!match || !RDN_TYPES.has(match[1].toLowerCase())) return null;
    if (!/^(?:\\(?:[0-9a-f]{2}|[ "#+,;<>=\\/])|[^\\"+;<>])+$/i.test(match[2])) return null;
    const name = unescapeRdnValue(match[2]);
    const value = name && foldName(name);
    if (!name || !value) return null;
    rdns.push({ type: match[1].toLowerCase(), value, name });
  }
  return rdns.length > 0 ? rdns : null;
}

function unescapeRdnValue(raw: string): string | null {
  try {
    const encoded = raw.replace(/\\([0-9a-f]{2})|\\(.)|%/gi, (_m, hex, char) =>
      hex ? `%${hex}` : encodeURIComponent(char ?? '%')
    );
    return decodeURIComponent(encoded).trim().toLowerCase();
  } catch {
    return null; // Hex escapes that are not valid UTF-8.
  }
}

/** AD finds a name also when accents, invisible characters or repeated spaces differ. */
function foldName(name: string): string {
  return name.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Compare two DNs by meaning, not by spelling. False when either is not a valid DN. */
export function isSameDn(a: string, b: string): boolean {
  const left = parseDn(a);
  const right = parseDn(b);
  return (
    !!left &&
    !!right &&
    left.length === right.length &&
    left.every((rdn, i) => rdn.type === right[i].type && rdn.name === right[i].name)
  );
}

function endsWithRdns(dn: ParsedRdn[], suffix: ParsedRdn[]): boolean {
  const offset = dn.length - suffix.length;
  return (
    offset >= 0 &&
    suffix.every((rdn, i) => rdn.type === dn[offset + i].type && rdn.value === dn[offset + i].value)
  );
}

/** The RDN directly below the domain root: the last one that is not a trailing DC=. */
function topContainer(rdns: ParsedRdn[]): ParsedRdn | undefined {
  return rdns.findLast((rdn) => rdn.type !== 'dc');
}

/**
 * True when `dn` ends with `baseDn` on a DN-component boundary (a leading `,`
 * before the base, or exact equality). Case-insensitive — DNs in AD are case-
 * insensitive by spec.
 *
 *   isDnUnderBase('CN=alice,OU=People,DC=corp,DC=local', 'DC=corp,DC=local')
 *     → true
 *   isDnUnderBase('DC=corp,DC=local', 'DC=corp,DC=local')
 *     → true (the base itself is in-scope)
 *   isDnUnderBase('CN=schema,CN=Configuration,DC=corp,DC=local', 'DC=corp,DC=local')
 *     → true (the Configuration partition still ends with the same suffix —
 *       callers that want to forbid the Configuration partition must add a
 *       separate denylist; this helper only enforces the suffix invariant)
 *   isDnUnderBase('CN=alice,DC=evil,DC=tld', 'DC=corp,DC=local')
 *     → false
 *   isDnUnderBase('CN=corp,DC=local,DC=evil', 'DC=corp,DC=local')
 *     → false (no comma-boundary match — important: substring tail alone is
 *       not a DN suffix)
 */
export function isDnUnderBase(dn: string | null | undefined, baseDn?: string): boolean {
  if (!dn) return false;
  // Read per call, so a changed environment is picked up. No base means no
  // scope to enforce: refuse rather than accept anything.
  const base = parseDn(baseDn ?? process.env.LDAP_BASE_DN ?? '');
  const target = parseDn(dn);
  return !!base && !!target && endsWithRdns(target, base);
}

/** AD-internal containers that user-facing routes must never operate on. */
const FORBIDDEN_CONTAINERS = ['schema', 'configuration', 'system'];

/**
 * Stricter than `isDnUnderBase`: in addition to the suffix check, refuses
 * the AD-internal partitions even when they nominally sit under the base.
 * Only the container directly below the domain root counts, so an ordinary
 * group called "System" inside an OU stays in scope.
 */
export function isDnInUserScope(dn: string | null | undefined, baseDn?: string): boolean {
  if (!isDnUnderBase(dn, baseDn)) return false;
  const rdns = parseDn(dn!)!;
  const top = topContainer(rdns);
  if (top?.type === 'cn' && FORBIDDEN_CONTAINERS.includes(top.value)) return false;
  // A DC= above the base is another partition: a DNS zone or a child domain.
  const dcCount = (parts: ParsedRdn[] | null) => parts?.filter((rdn) => rdn.type === 'dc').length;
  return dcCount(rdns) === dcCount(parseDn(baseDn ?? process.env.LDAP_BASE_DN ?? ''));
}

/** True for OU=Domain Controllers directly below the domain root and everything in it. */
export function isInDomainControllersOu(dn: string): boolean {
  const top = topContainer(parseDn(dn) ?? []);
  return top?.type === 'ou' && top.value === 'domain controllers';
}

/**
 * Zod-refine helper for schemas accepting DNs from request bodies.
 * Usage: `z.string().refine(isDnInUserScopeRefine, 'DN must be under LDAP_BASE_DN')`
 */
export const isDnInUserScopeRefine = (value: string): boolean => isDnInUserScope(value);
