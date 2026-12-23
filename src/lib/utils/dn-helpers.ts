/**
 * DN-aware helpers.
 *
 * DN values can contain RFC 4514–escaped commas (e.g.
 * `CN=Smith\,John,OU=People,...`). The helpers in this file split on commas
 * that are NOT escaped, then strip the attribute-type prefix
 * (e.g. `CN=`) from the leading RDN in an attribute-name-aware way.
 *
 * `ldapts` does not export a public DN string-parser, so we implement the
 * minimum needed: splitting into RDN strings, identifying the type/value of
 * the leading RDN, and recomposing a parent DN. We deliberately don't try to
 * cover compound RDNs (`CN=a+UID=b`) — AD doesn't produce them in normal
 * directories. For untrusted DN input, callers should also pass the result
 * through `isDnUnderBase` / `isDnInUserScope`.
 */

/**
 * Trim a part of a DN, but keep a space at its end that is escaped (`Sales\ `).
 * Only the ordinary space is padding in a DN; other whitespace belongs to the name.
 */
function trimDnPart(part: string): string {
    const start = part.replace(/^ +/, '');
    // The lookbehind lets a match start only at the beginning of a run of spaces, which keeps this linear.
    const trimmed = start.replace(/(?<! ) +$/, '');
    // An odd number of backslashes at the end escapes the first character that was cut.
    return /(?<!\\)(?:\\\\)*\\$/.test(trimmed) ? start.slice(0, trimmed.length + 1) : trimmed;
}

/**
 * Split a DN into top-level RDN strings, respecting backslash-escaped commas.
 * Returns the RDNs in directory order (leaf first).
 *
 *   splitDnRdns('CN=Smith\\,John,OU=People,DC=corp,DC=local')
 *     → ['CN=Smith\\,John', 'OU=People', 'DC=corp', 'DC=local']
 */
function splitDnRdns(dn: string): string[] {
    if (!dn) return [];
    const rdns: string[] = [];
    let current = '';
    let escaped = false;
    for (let i = 0; i < dn.length; i++) {
        const ch = dn[i];
        if (escaped) {
            current += ch;
            escaped = false;
            continue;
        }
        if (ch === '\\') {
            current += ch;
            escaped = true;
            continue;
        }
        if (ch === ',') {
            rdns.push(current);
            current = '';
            continue;
        }
        current += ch;
    }
    if (current.length > 0) rdns.push(current);
    return rdns.map(trimDnPart).filter(s => s.length > 0);
}

/**
 * DNS domain from a base DN (`DC=corp,DC=local` → `corp.local`).
 * Presentation only — do not feed the result back into a DN.
 */
export function dnsDomainFromBaseDn(dn: string): string | null {
    const dcs = splitDnRdns(dn)
        .map(parseRdn)
        .filter((rdn) => rdn.type.toLowerCase() === 'dc' && rdn.value)
        .map((rdn) => unescapeDnValue(rdn.value));
    return dcs.length > 0 ? dcs.join('.') : null;
}

/**
 * Parse a single RDN string into its type and value, respecting backslash-
 * escaped `=`. The first unescaped `=` is the type/value separator.
 *
 *   parseRdn('CN=Smith\\,John') → { type: 'CN', value: 'Smith\\,John' }
 *   parseRdn('CN=foo\\=bar')    → { type: 'CN', value: 'foo\\=bar' }
 */
function parseRdn(rdn: string): { type: string; value: string } {
    let escaped = false;
    for (let i = 0; i < rdn.length; i++) {
        const ch = rdn[i];
        if (escaped) {
            escaped = false;
            continue;
        }
        if (ch === '\\') {
            escaped = true;
            continue;
        }
        if (ch === '=') {
            return {
                type: rdn.substring(0, i).trim(),
                value: trimDnPart(rdn.substring(i + 1)),
            };
        }
    }
    return { type: '', value: trimDnPart(rdn) };
}

/**
 * Unescape an RFC 4514 DN value into its plain string form. Used only for
 * presentation (logs, UI labels) — DO NOT feed the result back into a DN.
 *
 *   unescapeDnValue('Smith\\,John') → 'Smith,John'
 *   unescapeDnValue('Plain')        → 'Plain'
 */
function unescapeDnValue(value: string): string {
    if (!value) return '';
    let out = '';
    for (let i = 0; i < value.length; i++) {
        const ch = value[i];
        if (ch === '\\' && i + 1 < value.length) {
            const next = value[i + 1];
            // Hex pair like `\2c` → 0x2c. Fall back to literal if not hex.
            if (/[0-9A-Fa-f]/.test(next) && i + 2 < value.length && /[0-9A-Fa-f]/.test(value[i + 2])) {
                const code = parseInt(value.substring(i + 1, i + 3), 16);
                out += String.fromCharCode(code);
                i += 2;
            } else {
                out += next;
                i += 1;
            }
            continue;
        }
        out += ch;
    }
    return out;
}

/**
 * Return the parent DN — every RDN except the first. Returns `''` for a
 * leaf-only or empty DN.
 *
 *   parentDn('CN=alice,OU=People,DC=corp,DC=local')
 *     → 'OU=People,DC=corp,DC=local'
 *   parentDn('CN=Smith\\,John,OU=People,DC=corp,DC=local')
 *     → 'OU=People,DC=corp,DC=local'   // escaped comma stays inside the RDN
 *   parentDn('DC=corp')                → ''
 */
export function parentDn(dn: string): string {
    const rdns = splitDnRdns(dn);
    if (rdns.length <= 1) return '';
    return rdns.slice(1).join(',');
}

/**
 * Return the leading RDN string (`CN=…` or `OU=…` etc.) of a DN, escaped form
 * preserved. Returns `''` for an empty DN.
 */
export function rdnOf(dn: string): string {
    const rdns = splitDnRdns(dn);
    return rdns[0] ?? '';
}

/**
 * Return the attribute type of the leading RDN — `'CN'`, `'OU'`, `'DC'`, …
 * Returns `''` if the DN is empty or unparseable. Always upper-cased so
 * callers can compare directly.
 */
export function rdnType(dn: string): string {
    const first = rdnOf(dn);
    if (!first) return '';
    return parseRdn(first).type.toUpperCase();
}

/**
 * Return the value of the leading RDN, in ESCAPED form (e.g. `'Smith\\,John'`).
 * Use this when you're recomposing a DN — pass the result straight back into
 * `<type>=<value>,<parent>` without further escaping.
 *
 * A backslash at the end is returned as `\5C`: ldapts splits a new DN at the
 * first comma without a backslash before it, so `\\,` would hide the comma.
 */
export function rdnValueEscaped(dn: string): string {
    const first = rdnOf(dn);
    if (!first) return '';
    return parseRdn(first).value.replace(/\\\\$/, '\\5C');
}

/**
 * Return the value of the leading RDN, UNESCAPED (e.g. `'Smith,John'`).
 * Use this ONLY for display — never feed it back into a DN.
 */
export function rdnValue(dn: string): string {
    return unescapeDnValue(rdnValueEscaped(dn));
}

/**
 * Extract the CN value from a DN in a DN-aware way. Returns the unescaped
 * value (suitable for display). Falls back to the input when the DN doesn't
 * start with a CN= RDN.
 *
 * Prefer this over `extractCNFromDN` for new callers.
 */
export function extractCN(dn: string): string {
    if (!dn) return '';
    const first = rdnOf(dn);
    if (!first) return dn;
    const { type, value } = parseRdn(first);
    if (type.toUpperCase() === 'CN') return unescapeDnValue(value);
    // Last-ditch: a bare name with no `=` or `,`.
    if (!dn.includes('=') && !dn.includes(',')) return dn;
    return '';
}

/**
 * Extract the CN (Common Name) from a Distinguished Name — regex-based
 * fallback for display-only contexts (table labels, log lines) where the DN
 * may be malformed and we only need a "best effort" pretty name. Do NOT use
 * for security decisions; use `extractCN` (DN-aware) instead.
 *
 * Example: "CN=Sales-RW,OU=Groups,DC=example,DC=com" -> "Sales-RW"
 */
export function extractCNFromDN(dn: string): string {
    if (!dn) return '';

    // If it's already just a name (no = or ,), return as is
    if (!dn.includes('=') && !dn.includes(',')) {
        return dn;
    }

    // Extract CN value from DN
    const cnMatch = dn.match(/^CN=([^,]+)/i);
    if (cnMatch) {
        return cnMatch[1];
    }

    // Fallback: just return the first segment before comma
    const firstSegment = dn.split(',')[0];
    if (firstSegment.includes('=')) {
        return firstSegment.split('=')[1];
    }

    return dn;
}

/**
 * Format a list of DNs to friendly names (display-only).
 */
export function formatGroupNames(groups: string[]): string[] {
    return groups.map(extractCNFromDN);
}

/**
 * Extract the first Organizational Unit (OU) or container name from a DN for grouping/display.
 *
 * Example: "CN=Domain Admins,OU=Groups,DC=corp,DC=local" -> "Groups"
 */
export function getOUFromDN(dn: string): string {
    if (!dn) return 'Unknown Location';
    const parts = dn.split(',');
    const ouPart = parts.find(p => p.trim().toUpperCase().startsWith('OU='));
    if (ouPart) {
        return ouPart.split('=')[1] || 'Unknown Location';
    }
    const containerPart = parts.find(p => p.trim().toUpperCase().startsWith('CN=') && p !== parts[0]);
    if (containerPart) {
        return containerPart.split('=')[1] || 'Unknown Location';
    }
    return 'Builtin / Root';
}

