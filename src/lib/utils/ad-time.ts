/**
 * Active Directory Generalized Time (YYYYMMDDHHMMSS[.f]Z) plus ISO-8601 / Date.
 * `new Date('20240523123456.0Z')` is Invalid Date in JS, and JSON then
 * serializes that as null, so this format needs its own parser.
 */

export function parseAdTime(value: unknown): Date | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (Array.isArray(value)) return parseAdTime(value[0]);

  const str = String(value).trim();
  if (!str) return null;

  const generalized = str.match(
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:[.,]\d+)?(Z|[+-]\d{2}:?\d{2})?$/i
  );
  if (generalized) {
    const year = Number(generalized[1]);
    const month = Number(generalized[2]) - 1;
    const day = Number(generalized[3]);
    const hour = Number(generalized[4]);
    const minute = Number(generalized[5]);
    const second = Number(generalized[6]);
    const zone = generalized[7];
    const date =
      !zone || zone.toUpperCase() === 'Z'
        ? new Date(Date.UTC(year, month, day, hour, minute, second))
        : new Date(year, month, day, hour, minute, second);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const iso = new Date(str);
  return Number.isNaN(iso.getTime()) ? null : iso;
}

/**
 * Unix time in ms as a Windows FileTime: 100 ns ticks since 1601. BigInt,
 * because the result is larger than 2^53; the constructor instead of a literal,
 * because the compile target is ES2017.
 */
export function unixMsToFileTime(unixMs: number): bigint {
  return (BigInt(Math.floor(unixMs)) + BigInt(11_644_473_600_000)) * BigInt(10_000);
}

const EXACT = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const EXACT_SECONDS = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'medium' });

/** "22 Dec 2026, 21:55" in the time zone of the browser. Unknown is `empty`, never "Invalid Date". */
export function formatDateTime(value: unknown, empty = '—', withSeconds = false): string {
  const date = parseAdTime(value);
  return date ? (withSeconds ? EXACT_SECONDS : EXACT).format(date) : empty;
}

/** "5 min ago" and "3 h ago" for the last 24 hours, then the exact time. */
export function formatRecent(value: unknown, empty = '—', now = Date.now()): string {
  const date = parseAdTime(value);
  if (!date) return empty;
  const minutes = Math.floor((now - date.getTime()) / 60_000);
  if (minutes < 0 || minutes >= 24 * 60) return formatDateTime(date);
  if (minutes < 1) return 'Just now';
  return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
}

export function toAdTimeIso(value: unknown): string {
  const date = parseAdTime(value);
  return date ? date.toISOString() : '';
}
