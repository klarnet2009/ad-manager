/**
 * Password Generator and Validation Utility
 *
 * Provides CSPRNG-based password generation using crypto.getRandomValues
 * with uniform distribution and zero bias, plus password complexity analysis.
 */

export interface PasswordRequirementsResult {
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

export interface PasswordStrengthResult {
  score: number; // 0 - 4
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
  percent: number;
}

const UPPERCASE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes confusing I, O
const LOWERCASE_CHARS = 'abcdefghijkmnpqrstuvwxyz'; // Excludes confusing l, o
const NUMBER_CHARS = '23456789'; // Excludes confusing 0, 1
const SPECIAL_CHARS = '!@#$%^&*()_+-=[]{}|;:,.<>?';

const ALL_CHARS = UPPERCASE_CHARS + LOWERCASE_CHARS + NUMBER_CHARS + SPECIAL_CHARS;

/**
 * Generate a cryptographically secure random password using Web Crypto CSPRNG.
 * Ensures at least one character from each character class.
 */
export function generatePassword(length = 16): string {
  const effectiveLength = Math.max(8, length);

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

/**
 * Check password against standard Active Directory complexity requirements.
 */
export function checkPasswordRequirements(password: string, requiredLength = 12): PasswordRequirementsResult {
  const minLength = password.length >= requiredLength;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);

  const isValid = minLength && hasUpper && hasLower && hasNumber && hasSpecial;

  return {
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    isValid,
  };
}

/**
 * Calculate password strength score (0 to 4).
 */
export function calculatePasswordStrength(password: string, requiredLength = 12): PasswordStrengthResult {
  if (!password) {
    return { score: 0, label: 'Weak', percent: 0 };
  }

  const reqs = checkPasswordRequirements(password, requiredLength);
  let score = 0;

  if (reqs.minLength) score += 1;
  if (reqs.hasUpper && reqs.hasLower) score += 1;
  if (reqs.hasNumber) score += 1;
  if (reqs.hasSpecial) score += 1;
  if (password.length >= 14 && score === 4) score = 4;

  const percent = Math.min(100, Math.round((score / 4) * 100));

  let label: 'Weak' | 'Fair' | 'Good' | 'Strong' = 'Weak';
  if (score === 2) label = 'Fair';
  else if (score === 3) label = 'Good';
  else if (score >= 4) label = 'Strong';

  return { score, label, percent };
}
