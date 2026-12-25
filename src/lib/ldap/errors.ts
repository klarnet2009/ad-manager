/**
 * LDAP Error Classification Module
 * Distinguishes retryable connection errors from non-retryable data errors.
 * Only connection-level errors warrant retry with reconnect.
 */

import { LDAPErrorCodes, type ErrorCode } from '../types';

const RETRYABLE_NETWORK_CODES = [
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  'ECONNABORTED',
];

const SOCKET_ERROR_PATTERNS = [
  'socket hang up',
  'socket closed',
  'connection reset',
];

const RETRYABLE_LDAP_CODES: number[] = [
  LDAPErrorCodes.BUSY,
  LDAPErrorCodes.UNAVAILABLE,
];

/** An error whose message is written for the administrator and holds no raw server text. */
export class DirectoryError extends Error {
  /** Set when the cause does not tell it. Read it with `directoryErrorCode`. */
  readonly code?: ErrorCode;
  /** The field of the request that has to change, by its name in the API. */
  readonly field?: string;

  constructor(message: string, options: ErrorOptions & { code?: ErrorCode; field?: string } = {}) {
    super(message, options);
    this.name = 'DirectoryError';
    this.code = options.code;
    this.field = options.field;
  }
}

/** Shown when a write was sent, or may have been sent, and no answer came: a timeout or a lost connection. */
export const WRITE_RESULT_UNKNOWN =
  'The directory did not answer in time, so it is not known whether the change was made. Check the object before you try again';

/**
 * What a failed directory call means for the caller. Services wrap errors, so
 * the causes are searched too. Undefined when the error says nothing useful.
 */
export function directoryErrorCode(error: unknown): ErrorCode | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error instanceof DirectoryError && error.code) return error.code;
  if (error.message === WRITE_RESULT_UNKNOWN) return 'result_unknown';
  if (error.name === 'NoSuchObjectError' || / not found$/.test(error.message)) return 'not_found';
  if (/ not in scope$/.test(error.message)) return 'forbidden';
  if (error.name === 'AlreadyExistsError') return 'name_taken';
  if (error.cause) return directoryErrorCode(error.cause);
  if (error instanceof DirectoryError) return undefined;
  if (
    // Services only ask with the service account, so this is its password and not that of a person.
    error.name === 'InvalidCredentialsError' ||
    /exceeded total deadline|timed out|Failed to establish LDAP connection|manager is shutting down/.test(error.message) ||
    classifyLdapError(error) === 'retryable'
  ) {
    return 'directory_unavailable';
  }
  return typeof (error as { code?: unknown }).code === 'number' ? 'refused' : undefined;
}

export interface RetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterMs: number;
}

export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 4000,
  jitterMs: 200,
};

export function classifyLdapError(error: unknown): 'retryable' | 'data' | 'unknown' {
  if (error == null || typeof error !== 'object') {
    return 'unknown';
  }

  // Already handled and worded by a nested service call.
  if (error instanceof DirectoryError) {
    return 'data';
  }

  const err = error as Record<string, any>;

  if (typeof err.code === 'string' && RETRYABLE_NETWORK_CODES.includes(err.code)) {
    console.log(`[LDAP-CONN] Error classified as retryable: ${err.code}`);
    return 'retryable';
  }

  if (typeof err.message === 'string') {
    const lowerMessage = err.message.toLowerCase();
    for (const pattern of SOCKET_ERROR_PATTERNS) {
      if (lowerMessage.includes(pattern)) {
        console.log(`[LDAP-CONN] Error classified as retryable: ${pattern}`);
        return 'retryable';
      }
    }
  }

  // ldapts puts the numeric LDAP result code of a server answer in `code`.
  if (typeof err.code === 'number') {
    // AD answers a request on a connection without a completed bind with operationsError.
    const needsBind = err.code === LDAPErrorCodes.OPERATIONS_ERROR &&
      String(err.message).toLowerCase().includes('successful bind');
    const result = needsBind || RETRYABLE_LDAP_CODES.includes(err.code) ? 'retryable' : 'data';
    console.log(`[LDAP-CONN] Error classified as ${result}: LDAP code ${err.code}`);
    return result;
  }

  if (typeof err.name === 'string') {
    if (err.name.endsWith('Error')) {
      const msg = err.message?.toString()?.toLowerCase() ?? '';
      if (
        msg.includes('timeout') ||
        msg.includes('econnreset') ||
        msg.includes('econnrefused') ||
        msg.includes('socket') ||
        msg.includes('connection') ||
        msg.includes('network')
      ) {
        console.log(`[LDAP-CONN] Error classified as retryable: ${err.name}`);
        return 'retryable';
      }
    }
  }

  if (typeof err.code === 'string' && err.code.startsWith('E')) {
    console.log(`[LDAP-CONN] Error classified as retryable: ${err.code}`);
    return 'retryable';
  }

  console.log(`[LDAP-CONN] Unclassified error, treating as non-retryable: ${err.name || typeof error}`);
  return 'unknown';
}

/**
 * Get user-friendly error message for connection-level errors.
 * Used by formatLDAPError to provide clear messages for retryable failures.
 */
export function getConnectionErrorMessage(error: unknown): string | null {
  if (error == null || typeof error !== 'object') return null;
  const err = error as Record<string, any>;

  if (typeof err.code === 'string') {
    switch (err.code) {
      case 'ECONNRESET': return 'Connection to directory server was reset. Please try again.';
      case 'ECONNREFUSED': return 'Unable to reach directory server. Please try again.';
      case 'ETIMEDOUT': return 'Connection to directory server timed out. Please try again.';
      case 'EPIPE': return 'Connection to directory server was broken. Please try again.';
      case 'ECONNABORTED': return 'Connection to directory server was aborted. Please try again.';
    }
  }

  if (typeof err.message === 'string') {
    const lower = err.message.toLowerCase();
    if (lower.includes('socket hang up')) return 'Connection to directory server was interrupted. Please try again.';
  }

  if (err.code === LDAPErrorCodes.BUSY) return 'Directory server is busy. Please try again.';
  if (err.code === LDAPErrorCodes.UNAVAILABLE) return 'Directory server is unavailable. Please try again.';

  return null;
}