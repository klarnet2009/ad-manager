/**
 * LDAP Utility Functions
 */

import { randomInt } from 'node:crypto';
import { Attribute, Change, type Client, type Entry } from 'ldapts';
import { DirectoryError, getConnectionErrorMessage } from './errors';
import { parseAdTime } from '../utils/ad-time';
import { parseDn } from '../utils/dn-scope';
import { UserAccountControlFlags } from '../types/user';
export { escapeLDAPFilter } from './queries';

/**
 * Error-message bank for known LDAP failure modes.
 *
 * Raw `ldapts` error messages can echo back DNs, attribute lists, or server
 * diagnostic strings that we don't want surfacing to the client. We map the
 * named errors to friendly text and return a generic "directory error" for
 * the rest; the raw error is logged server-side so ops can still diagnose.
 */
const LDAP_ERROR_MESSAGES: Record<string, string> = {
  InvalidCredentialsError: 'Invalid username or password',
  NoSuchObjectError: 'The requested object was not found',
  ConstraintViolationError: 'The operation violates a constraint',
  AlreadyExistsError: 'An object with this name already exists',
  ObjectClassViolationError: 'The operation violates object class rules',
  InsufficientAccessError: 'Insufficient access rights to perform this operation',
  InvalidDNSyntaxError: 'The supplied directory name is not valid',
  UnwillingToPerformError: 'The directory server refused to perform this operation',
  InvalidSyntaxError: 'A value has a format that the directory does not accept',
  NotAllowedOnNonLeafError: 'The object contains other objects, so it cannot be deleted',
};

/** Win32 codes at the start of an AD error text; they are more exact than the LDAP result code. */
const WIN32_ERROR_MESSAGES: Record<string, string> = {
  '0000052D': 'Active Directory rejected the password. It must meet the domain password policy and must not repeat a recent password',
};

function win32Code(error: any): string | undefined {
  return /^([0-9A-F]{8}):/i.exec(String(error?.message ?? ''))?.[1].toUpperCase();
}

const SERVICE_ERROR_MESSAGES = new Set([
  'User not found',
  'Group not found',
  'Computer not found',
  'OU not found',
  'User not in scope',
  'Group not in scope',
  'Computer not in scope',
  'OU not in scope',
]);

/**
 * Format LDAP error message
 */
export function formatLDAPError(error: any): string {
  // Log the raw error server-side regardless of which branch
  // returns, so the generic fallback never silently swallows diagnostic
  // detail. Logged once per call here so consumers don't have to remember.
  console.error('[LDAP-ERR]', error);

  if (error instanceof DirectoryError) {
    return error.message;
  }

  const win32Message = WIN32_ERROR_MESSAGES[win32Code(error) ?? ''];
  if (win32Message) {
    return win32Message;
  }

  if (error?.name && LDAP_ERROR_MESSAGES[error.name]) {
    return LDAP_ERROR_MESSAGES[error.name];
  }

  if (error instanceof Error && SERVICE_ERROR_MESSAGES.has(error.message)) {
    return error.message;
  }

  const connectionMessage = getConnectionErrorMessage(error);
  if (connectionMessage) {
    return connectionMessage;
  }

  if (error?.code === 'ECONNRESET' || error?.code === 'EPIPE' ||
      error?.code === 'ECONNREFUSED' || error?.code === 'ETIMEDOUT') {
    return 'Unable to connect to the directory server. Please try again.';
  }

  if (error?.message && typeof error.message === 'string' &&
      error.message.toLowerCase().includes('socket hang up')) {
    return 'Connection to the directory server was interrupted. Please try again.';
  }

  // Do NOT echo `error.message` to the client — it may carry
  // server-side DN/attribute detail. The raw message is in the server log
  // above for diagnostics.
  return 'A directory error occurred';
}

/**
 * Turn any thrown value into a DirectoryError that is safe to show.
 */
export function toDirectoryError(error: unknown): DirectoryError {
  if (error instanceof DirectoryError) return error;
  return new DirectoryError(formatLDAPError(error), { cause: error });
}

/** Warning for an object that was created, but could not be read again afterwards. */
export function readBackWarning(error: unknown): string {
  return `The new object could not be read back, so some of its values may be missing: ${toDirectoryError(error).message}`;
}

/**
 * Replace an attribute. An empty value clears it: AD rejects zero-length
 * values, so clearing is a replace with no values at all.
 */
export function replaceAttribute(type: string, value: string | string[] | null | undefined): Change {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return new Change({ operation: 'replace', modification: new Attribute({ type, values }) });
}

/** The root of the domain. Built-in objects live outside a narrowed search base. */
export function domainRootDn(): string {
  const domainParts = (parseDn(process.env.LDAP_BASE_DN ?? '') ?? []).filter((rdn) => rdn.type === 'dc');
  if (domainParts.length === 0) throw new Error('LDAP_BASE_DN has no domain part');
  return domainParts.map((rdn) => `DC=${rdn.value}`).join(',');
}

/** The SID at an offset, as text. Throws when it is malformed or runs past the end of the buffer. */
export function sidToString(buffer: Buffer, at = 0): string {
  const count = buffer.readUInt8(at + 1);
  if (buffer.readUInt8(at) !== 1 || count > 15) throw new Error('Malformed SID');
  const parts = [1, buffer.readUIntBE(at + 2, 6)];
  for (let i = 0; i < count; i++) parts.push(buffer.readUInt32LE(at + 8 + i * 4));
  return `S-${parts.join('-')}`;
}

// ACCESS_ALLOWED and ACCESS_ALLOWED_OBJECT, each also in its conditional (callback) form.
const ALLOW_ACE_TYPES = [0x00, 0x09];
const ALLOW_OBJECT_ACE_TYPES = [0x05, 0x0b];
const INHERIT_ONLY = 0x08;
// GENERIC_ALL, GENERIC_WRITE, WRITE_OWNER, WRITE_DAC.
const TAKEOVER_RIGHTS = 0x10000000 | 0x40000000 | 0x80000 | 0x40000;
const WRITE_PROPERTY = 0x20;
const CONTROL_ACCESS = 0x100;
// DS-Replication-Get-Changes-All, 1131f6ad-9c07-11d1-f79f-00c04fc2dcd2, in its binary byte order.
const GET_CHANGES_ALL = 'adf63111079cd111f79f00c04fc2dcd2';

/**
 * Read a binary security descriptor of the domain root (MS-DTYP 2.4.6) and
 * return the SIDs that control the domain through it: the owner, and everyone
 * who may rewrite the object, write all its properties, use every extended
 * right, or replicate password hashes. Deny entries are not subtracted.
 * Throws when the descriptor is malformed.
 */
export function controllingSids(descriptor: Buffer): string[] {
  const ownerAt = descriptor.readUInt32LE(4);
  const daclAt = descriptor.readUInt32LE(16);
  if (descriptor[0] !== 1 || !ownerAt || !daclAt) throw new Error('Security descriptor without an owner or a DACL');
  const sids = new Set([sidToString(descriptor, ownerAt)]);

  const daclSize = descriptor.readUInt16LE(daclAt + 2);
  const dacl = descriptor.subarray(daclAt, daclAt + daclSize);
  if (dacl.length !== daclSize) throw new Error('Truncated DACL');
  let at = 8;
  for (let left = dacl.readUInt16LE(4); left > 0; left--) {
    const size = dacl.readUInt16LE(at + 2);
    const ace = dacl.subarray(at, at + size);
    if (size < 4 || ace.length !== size) throw new Error('Malformed ACE');
    at += size;

    const isObjectAce = ALLOW_OBJECT_ACE_TYPES.includes(ace[0]);
    if (!isObjectAce && !ALLOW_ACE_TYPES.includes(ace[0])) continue;
    const mask = ace.readUInt32LE(4);
    let sidAt = 8;
    let objectType: string | null = null;
    if (isObjectAce) {
      const present = ace.readUInt32LE(8);
      sidAt = 12;
      if (present & 1) {
        objectType = ace.toString('hex', sidAt, sidAt + 16);
        sidAt += 16;
      }
      if (present & 2) {
        sidAt += 16;
        // A delegation for one class of objects below the root, for example help desk rights on users.
        if (ace[1] & INHERIT_ONLY) continue;
      }
    }
    const sid = sidToString(ace, sidAt);
    if (
      mask & TAKEOVER_RIGHTS ||
      (!objectType && mask & (WRITE_PROPERTY | CONTROL_ACCESS)) ||
      (objectType === GET_CHANGES_ALL && mask & CONTROL_ACCESS)
    ) {
      sids.add(sid);
    }
  }
  return [...sids];
}

/** How AD answers when the membership already is as wanted. */
const MEMBERSHIP_UNCHANGED = { add: '00000562', delete: '00000561' };

/** Add a group member or remove it. A membership that already is as wanted counts as success. */
export async function changeGroupMember(
  client: Pick<Client, 'modify'>,
  operation: 'add' | 'delete',
  groupDn: string,
  memberDn: string,
): Promise<void> {
  try {
    await client.modify(groupDn, [
      new Change({ operation, modification: new Attribute({ type: 'member', values: [memberDn] }) }),
    ]);
  } catch (error) {
    if (win32Code(error) !== MEMBERSHIP_UNCHANGED[operation]) throw error;
  }
}

/** Result codes of a delete-old/add-new modify when the value on the server has changed. */
const NO_SUCH_ATTRIBUTE = 16;
const ATTRIBUTE_OR_VALUE_EXISTS = 20;

/**
 * Change one single-valued attribute without overwriting a concurrent change.
 * The modify deletes exactly the value that was read, so the server refuses it
 * when someone else was faster; it is then retried once with fresh data.
 * `next` gets null for an absent attribute and returns null to clear it.
 * Pass the `signal` of withLdap, so that nothing is written after a timeout was reported.
 */
export async function compareAndSetAttribute(
  client: Pick<Client, 'search' | 'modify'>,
  dn: string,
  type: string,
  next: (current: string | null) => string | null,
  otherChanges: Change[] = [],
  signal?: AbortSignal,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const { searchEntries } = await client.search(dn, { scope: 'base', attributes: [type] });
    if (searchEntries.length === 0) {
      throw new DirectoryError('The requested object was not found');
    }
    // ldapts returns an empty array for a requested attribute that is absent.
    const value = searchEntries[0][type];
    const raw = Array.isArray(value) ? value[0] : value;
    const current = raw === undefined || raw === null ? null : String(raw);
    const wanted = next(current) || null;

    const changes = [...otherChanges];
    if (wanted !== current) {
      if (current !== null) {
        changes.push(new Change({ operation: 'delete', modification: new Attribute({ type, values: [current] }) }));
      }
      if (wanted !== null) {
        changes.push(new Change({ operation: 'add', modification: new Attribute({ type, values: [wanted] }) }));
      }
    }
    if (changes.length === 0) return;

    signal?.throwIfAborted();
    try {
      await client.modify(dn, changes);
      return;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== NO_SUCH_ATTRIBUTE && code !== ATTRIBUTE_OR_VALUE_EXISTS) throw error;
      if (attempt > 0) {
        throw new DirectoryError('The object was changed by someone else at the same time. Reload it and try again', { cause: error });
      }
    }
  }
}

/**
 * Apply account options to a raw userAccountControl value. Other bits are kept.
 */
export function withAccountFlags(
  current: string | null,
  options: { enabled?: boolean; passwordNeverExpires?: boolean },
): string {
  let uac = Number.parseInt(current ?? '', 10);
  // Writing a value built from an unreadable one would drop flags such as "smart card required".
  if (Number.isNaN(uac)) {
    throw new DirectoryError('The account state could not be read, so it was not changed');
  }
  const set = (flag: number, on: boolean) => {
    uac = on ? uac | flag : uac & ~flag;
  };
  if (options.enabled !== undefined) set(UserAccountControlFlags.ACCOUNTDISABLE, !options.enabled);
  if (options.passwordNeverExpires !== undefined) {
    set(UserAccountControlFlags.DONT_EXPIRE_PASSWORD, options.passwordNeverExpires);
  }
  return String(uac);
}

/**
 * Extract samAccountName from DN
 */
export function extractSamAccountName(dn: string): string {
  const match = dn.match(/CN=([^,]+)/i);
  return match ? match[1] : '';
}

/**
 * Extract OU path from DN
 */
export function extractOUPath(dn: string): string[] {
  const matches = dn.match(/OU=([^,]+)/gi);
  return matches ? matches.map(m => m.substring(3)) : [];
}

/**
 * Format DN for display
 */
export function formatDN(dn: string): string {
  return dn
    .split(',')
    .map(part => {
      const [key, value] = part.split('=');
      return `${key}=${value}`;
    })
    .join(', ');
}

/**
 * Validate DN format
 */
export function isValidDN(dn: string): boolean {
  const dnRegex = /^(CN|OU|DC)=[^,]+(,(CN|OU|DC)=[^,]+)*$/i;
  return dnRegex.test(dn);
}

/**
 * Validate samAccountName format
 */
export function isValidSamAccountName(name: string): boolean {
  // User samAccountName: max 20 chars; letters, digits, . - _ and inner spaces, as in the form schema
  const samRegex = /^(?=.{1,20}$)[a-zA-Z0-9._-]+(?: +[a-zA-Z0-9._-]+)*$/;
  return samRegex.test(name);
}

/**
 * Validate the name of a new group. The limit is 64 because the name also
 * becomes the CN; the other characters are the ones AD forbids in samAccountName.
 */
export function isValidGroupName(name: string): boolean {
  return /^(?=.{1,64}$)(?!\s)[^"/\\[\]:;|=,+*?<>\u0000-\u001f]*[^"/\\[\]:;|=,+*?<>\u0000-\u001f\s.]$/.test(name);
}

/**
 * Validate email format
 */
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Convert Windows file time to Date
 */
export function windowsFileTimeToDate(fileTime: string | number): Date {
  const time = typeof fileTime === 'string' ? parseInt(fileTime, 10) : fileTime;

  // Windows file time is 100-nanosecond intervals since January 1, 1601
  const windowsEpoch = new Date(1601, 0, 1).getTime();
  const msSinceWindowsEpoch = time / 10000;

  return new Date(windowsEpoch + msSinceWindowsEpoch);
}

/**
 * Convert Date to Windows file time
 */
export function dateToWindowsFileTime(date: Date): number {
  const windowsEpoch = new Date(1601, 0, 1).getTime();
  const msSinceWindowsEpoch = date.getTime() - windowsEpoch;
  return msSinceWindowsEpoch * 10000;
}

/**
 * Check if account is expired
 */
export function isAccountExpired(accountExpires: string | number | null): boolean {
  if (!accountExpires) return false;

  const expires = typeof accountExpires === 'string'
    ? parseInt(accountExpires, 10)
    : accountExpires;

  // 0x7FFFFFFFFFFFFFFF (9223372036854775807) means never expires
  if (expires === 0x7FFFFFFFFFFFFFFF || expires === 0) return false;

  const expiryDate = windowsFileTimeToDate(expires);
  return expiryDate < new Date();
}

/**
 * Check if password is expired
 */
export function isPasswordExpired(pwdLastSet: string | number | null, maxAgeDays = 90): boolean {
  if (!pwdLastSet) return true;

  const lastSet = typeof pwdLastSet === 'string'
    ? parseInt(pwdLastSet, 10)
    : pwdLastSet;

  // 0 means password must be changed on next login
  if (lastSet === 0) return true;

  const lastSetDate = windowsFileTimeToDate(lastSet);
  const maxAge = maxAgeDays * 24 * 60 * 60 * 1000;

  return Date.now() - lastSetDate.getTime() > maxAge;
}

/**
 * Generate random password
 *
 * Every choice, the shuffle included, comes from `crypto.randomInt` (CSPRNG),
 * because the output of Math.random() is predictable.
 *
 * NIST SP 800-63B Guidelines (as referenced):
 * - Allow at least 64 characters max length
 * - Allow all ASCII special characters and space
 * - Check against common password lists (breached passwords, dictionary words)
 * - No composition rules required (mixing character types doesn't improve security much)
 *
 * Note: This implementation generates random passwords with mixed character
 * types for compatibility with typical AD password requirements. For
 * enhanced security, consider integrating a common-password checker
 * (e.g., HaveIBeenPwned API) before setting passwords.
 */
export function generatePassword(length = 16): string {
  // Clamp length to [8, 64]: shorter is too weak, longer has no use.
  const len = Math.min(64, Math.max(8, Math.floor(length)));

  const lowercase = 'abcdefghijklmnopqrstuvwxyz';
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const numbers = '0123456789';
  const special = '!@#$%^&*()_+-=[]{}|;:,.<>?';

  const all = lowercase + uppercase + numbers + special;
  const chars: string[] = [];

  // Ensure at least one character from each category (CSPRNG selections).
  chars.push(lowercase[randomInt(0, lowercase.length)]);
  chars.push(uppercase[randomInt(0, uppercase.length)]);
  chars.push(numbers[randomInt(0, numbers.length)]);
  chars.push(special[randomInt(0, special.length)]);

  // Fill the rest from the full set.
  for (let i = chars.length; i < len; i++) {
    chars.push(all[randomInt(0, all.length)]);
  }

  // Fisher-Yates with CSPRNG. Sorting with a random comparator would be biased.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

/**
 * Escape LDAP DN special characters according to RFC 4514
 * Escapes: \ " , = + < > # ; NUL and leading/trailing spaces
 */
export function escapeLDAPDN(value: string): string {
  if (!value) return '';
  // Escape special characters
  let escaped = value
    .replace(/\\/g, '\\5c')
    .replace(/"/g, '\\22')
    .replace(/,/g, '\\2c')
    .replace(/=/g, '\\3d')
    .replace(/\+/g, '\\2b')
    .replace(/</g, '\\3c')
    .replace(/>/g, '\\3e')
    .replace(/#/g, '\\23')
    .replace(/;/g, '\\3b')
    .replace(/\u0000/g, '\\00');
  // Escape leading and trailing spaces
  if (escaped.startsWith(' ')) {
    escaped = '\\20' + escaped.slice(1);
  }
  if (escaped.endsWith(' ')) {
    escaped = escaped.slice(0, -1) + '\\20';
  }
  return escaped;
}

/**
 * Parse LDAP timestamp
 */
export function parseLDAPTimestamp(timestamp: string): Date {
  return parseAdTime(timestamp) ?? new Date();
}

/**
 * Format LDAP timestamp
 */
export function formatLDAPTimestamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');

  return `${year}${month}${day}${hours}${minutes}${seconds}.0Z`;
}

/**
 * Decode LDAP attribute value - handles Buffer to UTF-8 string conversion
 */
function decodeValue(value: any): any {
  if (Buffer.isBuffer(value)) {
    return value.toString('utf8');
  }
  return value;
}

/**
 * Extract data from ldapts Entry
 * ldapts returns entries as plain objects directly
 */
export function extractEntryData(entry: Entry): Record<string, any> {
  const result: Record<string, any> = {};

  // ldapts uses 'dn' property directly
  result.dn = entry.dn || '';

  // Copy all other attributes, decoding values as needed
  for (const [key, value] of Object.entries(entry)) {
    if (key === 'dn') continue;

    if (Array.isArray(value)) {
      // ldapts returns an empty array for a requested attribute that is absent.
      if (value.length === 0) continue;
      const decodedValues = value.map(decodeValue);
      result[key] = decodedValues.length === 1 ? decodedValues[0] : decodedValues;
    } else {
      result[key] = decodeValue(value);
    }
  }

  return result;
}
