/** What a console does with the name of a person: initials, and names for a new account. */

/** "AB" for Anna Bērziņa. The first two words that begin with a letter. */
export function initials(name: string): string {
  return name
    .split(/[\s,.\-_]+/)
    .filter((part) => /^[\p{L}\p{N}]/u.test(part))
    .slice(0, 2)
    .map((part) => [...part][0])
    .join('')
    .toUpperCase();
}

/** Letters that do not come apart into a base letter and a mark. */
const SPELLED: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', ł: 'l', þ: 'th', ı: 'i' };

/** sAMAccountName takes 20 characters. */
const LOGON_NAME_MAX = 20;

/**
 * "j.berzins" for Jānis Bērziņš. Empty for a name that is not written in Latin
 * letters: a guess at its spelling would become somebody's logon name.
 */
export function suggestLogonName(firstName: string, lastName: string): string {
  const plain = (text: string) =>
    text
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[ßæœøđðłþı]/g, (letter) => SPELLED[letter])
      .replace(/[\s'’`]/g, '');
  const [first, last] = [plain(firstName), plain(lastName)];
  if (!/^[a-z0-9-]*$/.test(first + last)) return '';
  const name = first && last ? `${first[0]}.${last}` : last || first;
  return name.slice(0, LOGON_NAME_MAX).replace(/[-.]+$/, '');
}
