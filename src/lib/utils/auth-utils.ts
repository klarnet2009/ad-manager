import { RolePermissions } from '../config/app.config';
import { SessionUser } from '../types/api';

/**
 * Check if user has permission
 */
export function hasPermission(user: SessionUser, permission: keyof typeof RolePermissions.admin): boolean {
  const rolePermissions = (RolePermissions as any)[user.role];
  if (!rolePermissions) {
    return false;
  }
  return rolePermissions[permission] || false;
}

/**
 * Why a sign-in did not succeed. `invalid` covers every reason that must not be
 * told to the caller (wrong password, unknown account, missing group).
 * `outdated` is only for the holder of a verified passkey that is older than the
 * password of its account.
 */
export class AuthError extends Error {
  constructor(
    readonly code: 'invalid' | 'locked' | 'unavailable' | 'outdated',
    readonly details: {
      /** For `locked`: seconds until the next try. */
      retryAfterSeconds?: number;
      /** This failure locked the account, named as in the audit log. */
      lockedAccount?: string;
    } = {},
  ) {
    super(
      code === 'unavailable'
        ? 'The directory is unavailable.'
        : code === 'locked'
          ? 'Too many failed sign-in attempts for this account.'
          : 'Invalid credentials or access denied.',
    );
    this.name = 'AuthError';
  }
}
