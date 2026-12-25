/**
 * Password Generator and Validation Utility
 *
 * Provides CSPRNG-based password generation using crypto.getRandomValues
 * with uniform distribution and zero bias, plus password complexity analysis.
 */

/** The rules for a password. A rule that is left out applies: nobody is told that a password is fine before the rules are known. */
export interface PasswordRuleSet {
  minLength?: number;
  maxLength?: number;
  requireUppercase?: boolean;
  requireLowercase?: boolean;
  requireNumbers?: boolean;
  requireSpecialChars?: boolean;
}

export interface PasswordRequirementsResult {
  minLength: boolean;
  maxLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

/**
 * What counts as a special character, in the browser and on the server: the
 * signs that Active Directory names for its complexity rule. A letter such as
 * "ā" is none, and neither is a space.
 */
export const SPECIAL_CHARACTER = /[!-/:-@[-`{-~]/;

export const DEFAULT_MIN_LENGTH = 12;
/** One of each kind of character. */
export const SHORTEST_GENERATED = 4;

const UPPERCASE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes confusing I, O
const LOWERCASE_CHARS = 'abcdefghijkmnpqrstuvwxyz'; // Excludes confusing l, o
const NUMBER_CHARS = '23456789'; // Excludes confusing 0, 1
// Only what can be read out on the phone and is on every keyboard: no brackets, quotes, carets or bars.
const SPECIAL_CHARS = '!@#$%&*+-=?';

const ALL_CHARS = UPPERCASE_CHARS + LOWERCASE_CHARS + NUMBER_CHARS + SPECIAL_CHARS;

/**
 * Generate a cryptographically secure random password using Web Crypto CSPRNG.
 * Ensures at least one character from each character class.
 */
export function generatePassword(length = 16): string {
  const effectiveLength = Math.max(SHORTEST_GENERATED, length);

  // Guarantee inclusion of all four character classes
  const guaranteed = [
    getRandomChar(UPPERCASE_CHARS),
    getRandomChar(LOWERCASE_CHARS),
    getRandomChar(NUMBER_CHARS),
    getRandomChar(SPECIAL_CHARS),
  ];

  const remainingLength = effectiveLength - guaranteed.length;
  const remaining: string[] = [];

  for (let i = 0; i < remainingLength; i++) {
    remaining.push(getRandomChar(ALL_CHARS));
  }

  // Combine and shuffle uniformly
  const combined = [...guaranteed, ...remaining];
  return secureShuffle(combined).join('');
}

/**
 * Get a single random character from a character set using rejection sampling
 * to eliminate modulo bias.
 */
function getRandomChar(charset: string): string {
  const maxValid = Math.floor(0xffffffff / charset.length) * charset.length;
  const buf = new Uint32Array(1);

  while (true) {
    crypto.getRandomValues(buf);
    const val = buf[0];
    if (val < maxValid) {
      return charset.charAt(val % charset.length);
    }
  }
}

/**
 * Fisher-Yates shuffle using CSPRNG
 */
function secureShuffle<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    const maxValid = Math.floor(0xffffffff / (i + 1)) * (i + 1);
    let j: number;

    while (true) {
      crypto.getRandomValues(buf);
      const val = buf[0];
      if (val < maxValid) {
        j = val % (i + 1);
        break;
      }
    }

    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }
  return result;
}

/** What the password has, and in `isValid` whether that is enough for these rules. */
export function checkPasswordRequirements(password: string, rules: PasswordRuleSet = {}): PasswordRequirementsResult {
  const result = {
    minLength: password.length >= (rules.minLength ?? DEFAULT_MIN_LENGTH),
    maxLength: password.length <= (rules.maxLength ?? Infinity),
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: SPECIAL_CHARACTER.test(password),
  };
  return {
    ...result,
    isValid:
      result.minLength &&
      result.maxLength &&
      (result.hasUpper || rules.requireUppercase === false) &&
      (result.hasLower || rules.requireLowercase === false) &&
      (result.hasNumber || rules.requireNumbers === false) &&
      (result.hasSpecial || rules.requireSpecialChars === false),
  };
}
