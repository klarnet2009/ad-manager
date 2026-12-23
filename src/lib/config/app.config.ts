/**
 * Application Configuration
 */

import { retentionDays } from './retention';

/**
 * Application metadata
 */
export const AppMetadata = {
  name: 'AD Manager',
  version: '2.0.1',
  description: 'Active Directory Management Web Application',
};

/**
 * Session configuration
 */
export const SessionConfig = {
  // The JWT signing secret is not configured here: getJwtSecret() in
  // auth.service.ts validates its length and rejects known insecure defaults.
  maxAge: Math.min(
    parseInt(process.env.SESSION_MAX_AGE || '3600000', 10),
    8 * 60 * 60 * 1000 // Max 8 hours
  ),
  cookieName: '__Host-ad-manager-session',
  /*
   * Cookie Security Notes:
   *
   * 1. __Host- prefix (APPLIED): The session cookie name carries the __Host- prefix
   *    for strict cookie isolation. Browsers only accept a __Host- cookie when it is
   *    set with Secure, path=/, and no Domain attribute, which guarantees the cookie
   *    is scoped to the exact host and cannot be set by subdomains. The options below
   *    satisfy these requirements (secure: true, path: '/', no domain).
   *    Note: __Host- cookies require HTTPS in production; browsers make an exception
   *    for http://localhost in development. Plain-HTTP access over a non-localhost
   *    host/IP will NOT receive the cookie. Renaming the cookie invalidates any
   *    existing sessions on deploy (users must re-authenticate).
   *
   * 2. partitioned attribute: For cross-site requests in embedded contexts (e.g., iframes),
   *    consider adding partitioned: true. This uses the Cookies Having Independent
   *    Partitioned State (CHIPS) model. Only needed if the app is embedded in
   *    cross-site contexts.
   *
   * 3. HTTPS requirement: secure is forced on (required by the __Host- prefix). This
   *    is mandatory for session cookies and is satisfied by HTTPS in prod / localhost
   *    in dev.
   */
  cookieOptions: {
    httpOnly: true,
    secure: true,
    sameSite: 'strict' as const,
    path: '/',
  },
};

/**
 * Feature flags
 */
export const FeatureFlags = {
  enableBulkOperations: process.env.ENABLE_BULK_OPERATIONS !== 'false',
};

/**
 * Audit log configuration
 */
export const AuditLogConfig = {
  get retentionDays() {
    return retentionDays('AUDIT_LOG_RETENTION_DAYS');
  },
};

/**
 * Retention for the persisted slow-LDAP-operation log
 * (ldap_slow_operations). Shorter than the audit log's default: this is
 * operational/perf data for diagnosing gateway timeouts, not a
 * compliance record.
 */
export const DiagnosticsConfig = {
  get retentionDays() {
    return retentionDays('DIAGNOSTICS_RETENTION_DAYS');
  },
};

/**
 * Role permissions
 *
 * Each area (OUs, computers, passkeys and so on) has its own permission, so
 * that granting one does not grant another.
 */
export const RolePermissions = {
  admin: {
    canCreateUsers: true,
    canEditUsers: true,
    canDeleteUsers: true,
    canResetPasswords: true,
    canEnableDisableUsers: true,
    canCreateGroups: true,
    canEditGroups: true,
    canDeleteGroups: true,
    canManageSecurityGroups: true,
    canManagePermissions: true,
    canBulkOperations: true,
    canViewAuditLogs: true,
    canExport: true,
    canManageGroupPolicies: true,
    canManageOUs: true,
    canManageComputers: true,
    canManagePasskeys: true,
  },
  operator: {
    canCreateUsers: true,
    canEditUsers: true,
    canDeleteUsers: false,
    canResetPasswords: true,
    canEnableDisableUsers: true,
    canCreateGroups: true,
    canEditGroups: true,
    canDeleteGroups: false,
    canManageSecurityGroups: false,
    canManagePermissions: false,
    canBulkOperations: true,
    canViewAuditLogs: true,
    canExport: true,
    // A policy linked to the domain or to Domain Controllers controls every machine.
    canManageGroupPolicies: false,
    canManageOUs: false,
    canManageComputers: true,
    canManagePasskeys: true,
  },
  read_only: {
    canCreateUsers: false,
    canEditUsers: false,
    canDeleteUsers: false,
    canResetPasswords: false,
    canEnableDisableUsers: false,
    canCreateGroups: false,
    canEditGroups: false,
    canDeleteGroups: false,
    canManageSecurityGroups: false,
    canManagePermissions: false,
    canBulkOperations: false,
    // Audit logs include IP addresses and full DNs of other admins, so
    // read_only neither views nor exports them.
    canViewAuditLogs: false,
    canExport: false,
    canManageGroupPolicies: false,
    canManageOUs: false,
    canManageComputers: false,
    // A passkey is a lasting credential, so read_only cannot register one.
    canManagePasskeys: false,
  },
};
