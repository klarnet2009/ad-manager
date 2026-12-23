/**
 * Application Configuration
 */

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
 * API configuration
 */
export const APIConfig = {
  rateLimit: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 100,
  },
  cors: {
    // Security: Explicit origin, never use '*' in production
    origin: process.env.CORS_ORIGIN || (process.env.NODE_ENV === 'production'
      ? process.env.NEXTAUTH_URL
      : 'http://localhost:3000'),
    credentials: true,
  },
};

/**
 * UI configuration
 */
export const UIConfig = {
  theme: {
    primaryColor: '#3b82f6',
    secondaryColor: '#64748b',
    successColor: '#22c55e',
    warningColor: '#f59e0b',
    errorColor: '#ef4444',
  },
  pagination: {
    defaultPageSize: 20,
    pageSizeOptions: [10, 20, 50, 100],
  },
  dateFormat: 'MMM dd, yyyy',
  timeFormat: 'HH:mm:ss',
  dateTimeFormat: 'MMM dd, yyyy HH:mm:ss',
};

/**
 * Logging configuration
 */
export const LoggingConfig = {
  level: process.env.LOG_LEVEL || 'info',
  enableConsole: true,
  enableFile: process.env.ENABLE_FILE_LOGGING === 'true',
  filePath: process.env.LOG_FILE_PATH || './logs',
  maxFileSize: 10 * 1024 * 1024, // 10MB
  maxFiles: 5,
};

/**
 * Audit log configuration
 */
export const AuditLogConfig = {
  retentionDays: parseInt(process.env.AUDIT_LOG_RETENTION_DAYS || '90', 10),
  logLevel: 'info',
};

/**
 * Retention for the persisted slow-LDAP-operation log
 * (ldap_slow_operations). Shorter than the audit log's default: this is
 * operational/perf data for diagnosing gateway timeouts, not a
 * compliance record.
 */
export const DiagnosticsConfig = {
  retentionDays: parseInt(process.env.DIAGNOSTICS_RETENTION_DAYS || '14', 10),
};

/**
 * Cache configuration
 */
export const CacheConfig = {
  enabled: process.env.ENABLE_CACHE !== 'false',
  ttl: {
    users: 300, // 5 minutes
    groups: 300, // 5 minutes
    searchResults: 60, // 1 minute
  },
  maxSize: 1000,
};

/**
 * Validation configuration
 */
export const ValidationConfig = {
  samAccountName: {
    minLength: 1,
    maxLength: 20,
    pattern: /^[a-zA-Z0-9._-]+$/,
  },
  password: {
    minLength: 8,
    maxLength: 256,
    requireUppercase: true,
    requireLowercase: true,
    requireNumbers: true,
    requireSpecialChars: true,
  },
  email: {
    pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  },
  displayName: {
    maxLength: 256,
  },
  description: {
    maxLength: 1024,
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
