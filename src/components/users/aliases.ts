/**
 * `proxyAddresses`: "SMTP:" marks the primary address, "smtp:" the others. The primary one is also the mail address.
 * Entries of another type, such as "sip:" and "X500:", are not mail addresses and are only kept or removed.
 */

export interface AliasChange {
  addresses: string[];
  /** Set when the mail address changes with it. */
  mail?: string;
}

export const addressOf = (entry: string) => entry.slice(entry.indexOf(':') + 1);
export const isPrimary = (entry: string) => entry.startsWith('SMTP:');
export const isMailAlias = (entry: string) => /^smtp:/i.test(entry);
/** "SIP" for "sip:jane@example.com". */
export const aliasType = (entry: string) => entry.slice(0, Math.max(0, entry.indexOf(':'))).toUpperCase();
export const isAddress = (entry: string, address: string) => isMailAlias(entry) && addressOf(entry).toLowerCase() === address.toLowerCase();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (text: string) => EMAIL.test(text);

/** Why this address cannot be added, or undefined. */
export function aliasError(entries: string[], address: string): string | undefined {
  if (!isEmail(address)) return 'Enter a full address, such as jane@example.com';
  if (entries.some((entry) => isAddress(entry, address))) return 'This address is in the list already';
  return undefined;
}

export function addAlias(entries: string[], address: string): AliasChange {
  return entries.some(isMailAlias)
    ? { addresses: [...entries, `smtp:${address}`] }
    : { addresses: [...entries, `SMTP:${address}`], mail: address };
}

export function makePrimary(entries: string[], entry: string): AliasChange {
  const mail = addressOf(entry);
  return {
    addresses: entries.map((other) => (other === entry ? `SMTP:${mail}` : isPrimary(other) ? `smtp:${addressOf(other)}` : other)),
    mail,
  };
}

/** The aliases for a new mail address: it becomes the primary one, and the former one goes on as an alias. Without a primary address there is nothing to keep in step. */
export function followMail(entries: string[], mail: string): string[] {
  const primary = entries.find(isPrimary);
  if (!primary || isAddress(primary, mail)) return entries;
  const listed = entries.find((entry) => isAddress(entry, mail));
  return makePrimary(listed ? entries : [...entries, `smtp:${mail}`], listed ?? `smtp:${mail}`).addresses;
}

/** Without its primary address the next one takes over, because mail needs one. */
export function removeAlias(entries: string[], entry: string): AliasChange {
  const addresses = entries.filter((other) => other !== entry);
  if (!isPrimary(entry)) return { addresses };
  const next = addresses.find((other) => other.startsWith('smtp:'));
  return next ? makePrimary(addresses, next) : { addresses, mail: '' };
}
