/**
 * Error Handling Utilities
 *
 * Provides safe error responses that don't leak internal details.
 *
 * ALL API route handlers under `src/app/api/.../route.ts`
 * must funnel error responses through `getSafeErrorMessage` or `createSafeErrorResponse`
 * — never return raw error messages directly to the client. Raw error messages
 * frequently leak server-side detail (LDAP DNs, credentials, internal file paths,
 * stack frames). This module maps known LDAP error names to user-friendly strings,
 * masks sensitive credentials/tokens, and provides correlation error IDs.
 */

/**
 * Patterns that indicate sensitive data in errors that must be masked
 */
export const SENSITIVE_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /credential/i,
  /api[_-]?key/i,
  /bearer/i,
  /auth/i,
  /jwt/i,
  /ldap[_-]?bind/i,
  /connection[_-]?string/i,
  /[\w.-]+@[\w.-]+\.\w+/, // Email addresses
  /\b\d{10,}\b/,           // Long numbers (tokens, internal IDs)
];

/**
 * Patterns that indicate internal details we should never expose
 */
export const INTERNAL_ERROR_PATTERNS = [
  /stack\s*trace/i,
  /at\s+.*\(.*:\d+:\d+\)/i,
  /^\s*at\s+/m,
  /\[object\s+Object\]/,
  /\[native\s+code\]/,
  /internal\s+module/,
  /node:internal/,
  /\.next\/[^/]+/,
  /webpack-internal/,
];

/**
 * LDAP error-name → user-facing message. These match the class names raised
 * by `ldapts` (see node_modules/ldapts/dist/index.d.ts).
 */
const LDAP_ERROR_MESSAGES: Record<string, string> = {
  NoSuchObjectError: 'The requested object was not found.',
  InvalidCredentialsError: 'Authentication failed. Please check your credentials.',
  EntryAlreadyExistsError: 'An object with that name already exists.',
  AlreadyExistsError: 'An object with that name already exists.',
  ConstraintViolationError: 'The operation violates a directory constraint.',
  ObjectClassViolationError: 'The operation violates object class rules.',
  InsufficientAccessRightsError: 'You do not have sufficient rights to perform this operation.',
  InsufficientAccessError: 'You do not have sufficient rights to perform this operation.',
  InvalidDNSyntaxError: 'The supplied DN is malformed.',
  UnwillingToPerformError: 'The directory refused to perform the operation.',
  NamingViolationError: 'The proposed name violates the directory naming rules.',
  NoSuchAttributeError: 'A referenced attribute does not exist in the directory.',
  OperationsError: 'The directory could not complete the operation.',
  ProtocolError: 'A protocol-level error occurred while talking to the directory.',
  StrongAuthRequiredError: 'The directory requires a stronger authentication method.',
  TimeLimitExceededError: 'The directory operation timed out.',
  SizeLimitExceededError: 'The directory returned too many results.',
};

/**
 * Substring patterns in already-sanitized messages → user-facing message.
 * Used as a fallback when the error didn't carry a recognized `name`.
 */
const ERROR_MESSAGES: Record<string, string> = {
  'User not found': 'The requested user could not be found.',
  'Group not found': 'The requested group could not be found.',
  'Computer not found': 'The requested computer could not be found.',
  'OU not found': 'The requested organizational unit could not be found.',
  'Invalid credentials': 'Authentication failed. Please check your credentials.',
  'LDAP bind failed': 'Authentication failed.',
  'ECONNREFUSED': 'Unable to connect to directory service.',
  'ETIMEDOUT': 'Directory service request timed out.',
  'LDAP': 'A directory service error occurred. Please try again later.',
  'timeout': 'The operation timed out. Please try again.',
  'permission': 'You do not have permission to perform this action.',
  'Access Denied': 'Access denied.',
  'Insufficient Rights': 'You do not have sufficient rights to perform this operation.',
  'not in scope': 'The target object is outside the configured directory scope.',
  'default': 'An unexpected error occurred. Please try again or contact support.',
};

/**
 * Check if error message contains sensitive data
 */
export function containsSensitiveData(message: string): boolean {
  if (!message || typeof message !== 'string') return false;
  return SENSITIVE_PATTERNS.some(pattern => pattern.test(message));
}

/**
 * Sanitize an error message by stripping internal details and checking for sensitive data
 */
export function sanitizeErrorMessage(error: unknown): string {
  if (error === null || error === undefined) {
    return ERROR_MESSAGES.default;
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  if (!rawMessage || rawMessage === '[object Object]') {
    return ERROR_MESSAGES.default;
  }

  // If the error contains sensitive patterns (passwords, tokens, credentials, connection strings)
  // mask it immediately unless it matches a clean known safe substring like "Invalid credentials".
  if (
    containsSensitiveData(rawMessage) &&
    !rawMessage.toLowerCase().includes('invalid credentials')
  ) {
    console.error('[SECURITY] Sensitive data detected in error, masking message');
    return 'An internal error occurred. The details have been logged.';
  }

  // Strip stack traces and internal file paths
  let sanitized = rawMessage;
  for (const pattern of INTERNAL_ERROR_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[internal]');
  }
  sanitized = sanitized.replace(/\s+/g, ' ').trim();

  // In production, avoid leaking internal LDAP or DN error details
  if (process.env.NODE_ENV === 'production') {
    if (sanitized.includes('LDAP') || sanitized.includes('DN=') || sanitized.includes('dc=')) {
      return 'A directory service error occurred. Please contact your administrator.';
    }
  }

  // Check known substring patterns
  for (const [pattern, safeMessage] of Object.entries(ERROR_MESSAGES)) {
    if (pattern !== 'default' && sanitized.toLowerCase().includes(pattern.toLowerCase())) {
      return safeMessage;
    }
  }

  // In production, generic fallback for unknown errors
  if (process.env.NODE_ENV === 'production') {
    return ERROR_MESSAGES.default;
  }

  // In development/test, return default if message is unrecognizable or internal
  if (sanitized.length > 200) {
    return sanitized.substring(0, 200) + '...';
  }

  return ERROR_MESSAGES.default;
}

/**
 * Get a safe, user-friendly error message.
 *
 * Logs the full error server-side and returns ONE OF:
 *  0. The message of a DirectoryError (see src/lib/ldap/errors.ts) unchanged,
 *  1. A mapped LDAP-error string (when `error.name` matches a known LDAP class),
 *  2. A mapped substring string (when the sanitized message hits a known pattern),
 *  3. The supplied `fallback` (or the generic default if no fallback was given).
 *
 * @param error    The thrown value.
 * @param fallback Optional caller-side fallback string or context tag.
 */
export function getSafeErrorMessage(error: unknown, fallback?: string): string {
  const looksLikeUserMessage = !!fallback && (fallback.length > 32 || /[.!?]\s*$/.test(fallback));
  const logTag = !looksLikeUserMessage ? fallback : undefined;
  const userFallback = looksLikeUserMessage ? fallback : undefined;

  // Services throw DirectoryError only with text written for the person.
  if (error instanceof Error && error.name === 'DirectoryError') {
    console.error(`[${logTag || 'ERROR'}]`, error);
    return error.message;
  }

  // Map by error-name first — this is the most reliable signal for ldapts errors.
  if (error && typeof error === 'object' && 'name' in error) {
    const name = String((error as { name?: unknown }).name || '');
    if (name && LDAP_ERROR_MESSAGES[name]) {
      console.error(`[${logTag || 'ERROR'}]`, error);
      return LDAP_ERROR_MESSAGES[name];
    }
  }

  // Log full error server-side for debugging
  console.error(`[${logTag || 'ERROR'}]`, error);

  // Check mapped substring patterns directly first if it's an Error
  const rawMessage = error instanceof Error ? error.message : (typeof error === 'string' ? error : '');
  if (rawMessage) {
    for (const [pattern, safeMessage] of Object.entries(ERROR_MESSAGES)) {
      if (pattern !== 'default' && rawMessage.toLowerCase().includes(pattern.toLowerCase())) {
        return safeMessage;
      }
    }
  }

  // Sensitive data check
  if (rawMessage && containsSensitiveData(rawMessage)) {
    return 'An internal error occurred. The details have been logged.';
  }

  return userFallback || ERROR_MESSAGES.default;
}

/**
 * Create a safe error response for API routes
 */
export function createErrorResponse(error: unknown, context?: string, status = 400) {
  return {
    error: getSafeErrorMessage(error, context),
    status,
  };
}

/**
 * Create a safe error response with correlation error ID for tracking
 */
export function createSafeErrorResponse(error: unknown, context?: string, status = 400) {
  const errorId = `ERR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

  // Log full error with error ID for correlation
  console.error(`[${errorId}][${context || 'ERROR'}]`, error);

  return {
    error: getSafeErrorMessage(error, context),
    errorId,
    status,
  };
}

/**
 * Extract safe details from an error for logging (not for client response)
 */
export function extractErrorDetails(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
      cause: error.cause,
    };
  }
  return { error: String(error) };
}

