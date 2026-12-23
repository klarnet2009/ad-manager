/** `proxyAddresses`: "SMTP:" marks the primary address, "smtp:" the others. The primary one is also the mail address. */

export interface AliasChange {
  addresses: string[];
  /** Set when the mail address changes with it. */
  mail?: string;
}

export const addressOf = (entry: string) => entry.slice(entry.indexOf(':') + 1);
export const isPrimary = (entry: string) => entry.startsWith('SMTP:');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (text: string) => EMAIL.test(text);

/** Why this address cannot be added, or undefined. */
export function aliasError(entries: string[], address: string): string | undefined {
  if (!isEmail(address)) return 'Enter a full address, such as jane@example.com';
  if (entries.some((entry) => addressOf(entry).toLowerCase() === address.toLowerCase())) return 'This address is in the list already';
  return undefined;
}

export function addAlias(entries: string[], address: string): AliasChange {
  return entries.length === 0 ? { addresses: [`SMTP:${address}`], mail: address } : { addresses: [...entries, `smtp:${address}`] };
}

export function makePrimary(entries: string[], entry: string): AliasChange {
  const mail = addressOf(entry);
  return {
    addresses: entries.map((other) => (other === entry ? `SMTP:${mail}` : isPrimary(other) ? `smtp:${addressOf(other)}` : other)),
    mail,
  };
}

/** Without its primary address the next one takes over, because mail needs one. */
export function removeAlias(entries: string[], entry: string): AliasChange {
  const addresses = entries.filter((other) => other !== entry);
  if (!isPrimary(entry)) return { addresses };
  const next = addresses.find((other) => other.startsWith('smtp:'));
  return next ? makePrimary(addresses, next) : { addresses, mail: '' };
}
