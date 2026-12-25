import { getAppSetting } from '../db/sqlite';
import { SPECIAL_CHARACTER } from '../utils/password-generator';

export const PasswordPolicy = {
  get minLength() {
    return Number(getAppSetting('password_min_length', process.env.PASSWORD_MIN_LENGTH || '12'));
  },
  get maxLength() {
    return Number(getAppSetting('password_max_length', process.env.PASSWORD_MAX_LENGTH || '256'));
  },
  get requireUppercase() {
    return getAppSetting('password_require_uppercase', String(process.env.PASSWORD_REQUIRE_UPPERCASE !== 'false')) === 'true';
  },
  get requireLowercase() {
    return getAppSetting('password_require_lowercase', String(process.env.PASSWORD_REQUIRE_LOWERCASE !== 'false')) === 'true';
  },
  get requireNumbers() {
    return getAppSetting('password_require_numbers', String(process.env.PASSWORD_REQUIRE_NUMBERS !== 'false')) === 'true';
  },
  get requireSpecialChars() {
    return getAppSetting('password_require_special', String(process.env.PASSWORD_REQUIRE_SPECIAL !== 'false')) === 'true';
  },
  maxAgeDays: 90,
  historyCount: 24,
};

export function validatePasswordComplexity(password: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const policy = PasswordPolicy;

  if (password.length < policy.minLength) errors.push(`Password must be at least ${policy.minLength} characters`);
  if (password.length > policy.maxLength) errors.push(`Password must not exceed ${policy.maxLength} characters`);
  if (policy.requireUppercase && !/[A-Z]/.test(password)) errors.push('Password must contain at least one uppercase letter');
  if (policy.requireLowercase && !/[a-z]/.test(password)) errors.push('Password must contain at least one lowercase letter');
  if (policy.requireNumbers && !/[0-9]/.test(password)) errors.push('Password must contain at least one number');
  if (policy.requireSpecialChars && !SPECIAL_CHARACTER.test(password)) {
    errors.push('Password must contain at least one special character');
  }

  return { valid: errors.length === 0, errors };
}
