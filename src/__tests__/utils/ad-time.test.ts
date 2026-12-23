import { describe, expect, it } from 'vitest';
import { formatDateTime, formatRecent, parseAdTime, toAdTimeIso } from '@/lib/utils/ad-time';
import { parseUserEntry } from '@/lib/ldap/queries';

describe('parseAdTime', () => {
  it('parses AD Generalized Time as UTC', () => {
    const date = parseAdTime('20240523123456.0Z');
    expect(date).toBeInstanceOf(Date);
    expect(date?.toISOString()).toBe('2024-05-23T12:34:56.000Z');
  });

  it('parses Generalized Time without a fraction', () => {
    const date = parseAdTime('20240101090000Z');
    expect(date?.toISOString()).toBe('2024-01-01T09:00:00.000Z');
  });

  it('parses ISO-8601 and Date objects', () => {
    expect(parseAdTime('2024-01-01T09:00:00Z')?.toISOString()).toBe('2024-01-01T09:00:00.000Z');
    expect(parseAdTime(new Date('2024-06-04T00:00:00Z'))?.toISOString()).toBe(
      '2024-06-04T00:00:00.000Z'
    );
  });

  it('unwraps LDAP arrays and rejects invalid values', () => {
    expect(parseAdTime(['20240523123456.0Z'])?.toISOString()).toBe('2024-05-23T12:34:56.000Z');
    expect(parseAdTime(null)).toBeNull();
    expect(parseAdTime('')).toBeNull();
    expect(parseAdTime('not-a-date')).toBeNull();
    expect(parseAdTime(new Date('invalid'))).toBeNull();
  });
});

describe('formatDateTime / toAdTimeIso', () => {
  it('writes day before month, relative only within 24 hours', () => {
    expect(formatDateTime(new Date(2026, 11, 22, 21, 55, 7))).toBe('22 Dec 2026, 21:55');
    expect(formatDateTime(new Date(2026, 11, 22, 21, 55, 7), '', true)).toBe('22 Dec 2026, 21:55:07');
    expect(formatDateTime('not a date')).toBe('—');
    const now = new Date(2026, 11, 22, 12, 0).getTime();
    expect(formatRecent(new Date(now), '—', now)).toBe('Just now');
    expect(formatRecent(new Date(now - 5 * 60_000), '—', now)).toBe('5 min ago');
    expect(formatRecent(new Date(now - 3 * 3_600_000), '—', now)).toBe('3 h ago');
    expect(formatRecent(new Date(2026, 11, 20, 9, 5), '—', now)).toBe('20 Dec 2026, 09:05');
    // The clock of the server may be ahead.
    expect(formatRecent(new Date(now + 60_000), '—', now)).toBe('22 Dec 2026, 12:01');
  });

  it('does not render Unknown for Generalized Time', () => {
    expect(formatDateTime('20240523123456.0Z', 'Unknown')).not.toBe('Unknown');
    expect(toAdTimeIso('20240523123456.0Z')).toBe('2024-05-23T12:34:56.000Z');
  });

  it('returns the empty label when the value is missing', () => {
    expect(formatDateTime('', 'Unknown')).toBe('Unknown');
    expect(toAdTimeIso(null)).toBe('');
  });
});

describe('parseUserEntry whenCreated', () => {
  it('keeps Generalized Time as a real Date so JSON does not become null', () => {
    const user = parseUserEntry({
      dn: 'CN=Jane Roe,OU=Staff,DC=example,DC=com',
      sAMAccountName: 'jane',
      userAccountControl: '512',
      whenCreated: '20240523123456.0Z',
    });
    expect(Number.isNaN(user.whenCreated.getTime())).toBe(false);
    expect(JSON.parse(JSON.stringify({ whenCreated: user.whenCreated })).whenCreated).toBe(
      '2024-05-23T12:34:56.000Z'
    );
  });
});
