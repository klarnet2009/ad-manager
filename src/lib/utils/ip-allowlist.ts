/**
 * Client address and IP allowlist utilities, shared by `src/proxy.ts` and the
 * route handlers.
 *
 * Parses IPv4 / IPv6 / IPv4-mapped-IPv6 addresses into BigInt values and
 * matches them against CIDR ranges, so the app can be restricted to one or
 * more trusted subnets (e.g. an office LAN) via the `IP_ALLOWLIST` env var.
 *
 * SECURITY NOTE: this is application-level filtering. With `TRUSTED_PROXY_HOPS`
 * set it trusts the `X-Forwarded-For` header, so the app port must then be
 * reachable only through that proxy. For hard enforcement, ALSO restrict at the
 * firewall / security-group / reverse-proxy layer.
 */

export type IpVersion = 4 | 6;

interface ParsedIp {
  value: bigint;
  version: IpVersion;
}

function parseIpv4(input: string): bigint | null {
  const parts = input.split('.');
  if (parts.length !== 4) return null;
  let value = BigInt(0);
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    // Reject ambiguous leading zeros ("192.168.001.1") — strict, matches node:net.
    if (part.length > 1 && part[0] === '0') return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value << BigInt(8)) | BigInt(n);
  }
  return value;
}

function parseIpv6(input: string): bigint | null {
  // Strip a zone index (e.g. "fe80::1%eth0").
  const zone = input.indexOf('%');
  if (zone !== -1) input = input.slice(0, zone);

  // Fold a trailing embedded IPv4 (e.g. "::ffff:192.168.0.1") into two hextets.
  const dotIdx = input.indexOf('.');
  if (dotIdx !== -1) {
    const colon = input.lastIndexOf(':', dotIdx);
    if (colon === -1) return null;
    const v4 = parseIpv4(input.slice(colon + 1));
    if (v4 === null) return null;
    const v4n = Number(v4);
    const g1 = ((v4n >>> 16) & 0xffff).toString(16);
    const g2 = (v4n & 0xffff).toString(16);
    input = input.slice(0, colon + 1) + g1 + ':' + g2;
  }

  const halves = input.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  const head = parseGroups(halves[0]);
  const tail = halves.length === 2 ? parseGroups(halves[1]) : [];
  if (head === null || tail === null) return null;

  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null; // "::" must stand for at least one group
    groups = [...head, ...new Array(missing).fill(0), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;

  let value = BigInt(0);
  for (const g of groups) {
    value = (value << BigInt(16)) | BigInt(g);
  }
  return value;
}

/**
 * Parse a textual IP into a numeric value + version, or null if malformed.
 * IPv4-mapped IPv6 (`::ffff:a.b.c.d`) is normalized to IPv4 so an IPv4 CIDR
 * rule matches a client that arrived over a dual-stack socket.
 */
export function parseIp(input: string): ParsedIp | null {
  const s = input.trim();
  if (s === '') return null;
  if (!s.includes(':')) {
    const v4 = parseIpv4(s);
    return v4 === null ? null : { value: v4, version: 4 };
  }
  const v6 = parseIpv6(s);
  if (v6 === null) return null;
  // ::ffff:0:0/96 — IPv4-mapped range: unwrap to the embedded IPv4.
  if (v6 >> BigInt(32) === BigInt(0xffff)) {
    return { value: v6 & BigInt(0xffffffff), version: 4 };
  }
  return { value: v6, version: 6 };
}

export function isValidIp(input: string): boolean {
  return parseIp(input) !== null;
}

/** Digits only: Number() alone reads an empty prefix as 0, which matches every address. */
function parsePrefix(text: string): number {
  return /^\d{1,3}$/.test(text.trim()) ? Number(text) : NaN;
}

/**
 * True if `entry` is a well-formed IP or CIDR (e.g. "10.0.0.0/8", "::1",
 * "192.168.1.5"). Used by env-validator to warn on typos.
 */
export function isValidCidr(entry: string): boolean {
  const slash = entry.indexOf('/');
  const rangeStr = slash === -1 ? entry : entry.slice(0, slash);
  const parsed = parseIp(rangeStr.trim());
  if (!parsed) return false;
  if (slash === -1) return true;
  const totalBits = parsed.version === 4 ? 32 : 128;
  const b = parsePrefix(entry.slice(slash + 1));
  return Number.isInteger(b) && b >= 0 && b <= totalBits;
}

/**
 * True if `ip` falls within `cidr`. A bare IP (no `/`) matches only itself.
 * Mismatched versions never match.
 */
export function cidrContains(cidr: string, ip: string): boolean {
  const slash = cidr.indexOf('/');
  const rangeStr = slash === -1 ? cidr : cidr.slice(0, slash);
  const range = parseIp(rangeStr.trim());
  const target = parseIp(ip);
  if (!range || !target) return false;
  if (range.version !== target.version) return false;

  const totalBits = range.version === 4 ? 32 : 128;
  let bits = totalBits;
  if (slash !== -1) {
    const b = parsePrefix(cidr.slice(slash + 1));
    if (!Number.isInteger(b) || b < 0 || b > totalBits) return false;
    bits = b;
  }
  // Compare only the network-prefix bits by shifting off the host bits.
  const shift = BigInt(totalBits - bits);
  return target.value >> shift === range.value >> shift;
}

/** Parse the comma-separated `IP_ALLOWLIST` env value into trimmed entries. */
export function parseAllowlist(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

/** True if `ip` matches any allowlist entry. Empty allowlist → caller decides. */
export function isIpAllowed(ip: string, allowlist: string[]): boolean {
  return allowlist.some((entry) => cidrContains(entry, ip));
}

// Random per process, so a client cannot send this header itself.
const PEER_HEADER = Symbol.for('ad-manager.peer-address-header');
const shared = globalThis as typeof globalThis & { [PEER_HEADER]?: string };

/** Name of the internal request header that carries the TCP peer address. */
export function peerAddressHeader(): string {
  return (shared[PEER_HEADER] ??= `x-peer-${globalThis.crypto.randomUUID()}`);
}

/** Number of reverse proxies in front of the app; 0 (the default) means forwarded headers are not trusted. */
export function trustedProxyHops(): number {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS);
  return Number.isInteger(hops) && hops >= 1 && hops <= 10 ? hops : 0;
}

/**
 * The client address, or null when it is not known.
 *
 * Each proxy appends the address it saw to X-Forwarded-For, so with N trusted
 * proxies the entry N from the right is the client; everything left of it was
 * sent by the client. A list that is too short did not pass all the proxies,
 * so the TCP peer is used.
 */
export function clientIpFromHeaders(headers: { get(name: string): string | null }): string | null {
  const hops = trustedProxyHops();
  if (hops > 0) {
    const forwarded = (headers.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim());
    const candidate = forwarded[forwarded.length - hops];
    if (candidate && isValidIp(candidate)) return candidate;
  }
  const peer = headers.get(peerAddressHeader());
  return peer && isValidIp(peer) ? peer.replace(/^::ffff:(?=\d+\.)/i, '') : null;
}
