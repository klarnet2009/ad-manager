/**
 * LDAP Client Type Definitions
 */

export interface LDAPConfig {
  url: string;
  baseDN: string;
  bindDN: string;
  bindPassword: string;
  searchBase: string;
  tlsOptions?: {
    rejectUnauthorized?: boolean;
    ca?: string | Buffer;
  };
  connectTimeout?: number;
  timeout?: number;
  maxRetries?: number;
  healthCheckIdle?: number;
}



export interface LDAPSearchOptions {
  filter: string;
  scope?: 'base' | 'one' | 'sub';
  attributes?: string[];
  sizeLimit?: number;
  timeLimit?: number;
  paged?: boolean;
}

export interface LDAPSearchResult<T = any> {
  entries: T[];
  total: number;
  hasMore: boolean;
}

export enum LDAPErrorCodes {
  SUCCESS = 0,
  OPERATIONS_ERROR = 1,
  PROTOCOL_ERROR = 2,
  TIME_LIMIT_EXCEEDED = 3,
  SIZE_LIMIT_EXCEEDED = 4,
  COMPARE_FALSE = 5,
  COMPARE_TRUE = 6,
  AUTH_METHOD_NOT_SUPPORTED = 7,
  STRONG_AUTH_REQUIRED = 8,
  REFERRAL = 10,
  ADMIN_LIMIT_EXCEEDED = 11,
  UNAVAILABLE_CRITICAL_EXTENSION = 12,
  CONFIDENTIALITY_REQUIRED = 13,
  SASL_BIND_IN_PROGRESS = 14,
  NO_SUCH_ATTRIBUTE = 16,
  UNDEFINED_ATTRIBUTE_TYPE = 17,
  INAPPROPRIATE_MATCHING = 18,
  CONSTRAINT_VIOLATION = 19,
  ATTRIBUTE_OR_VALUE_EXISTS = 20,
  INVALID_ATTRIBUTE_SYNTAX = 21,
  NO_SUCH_OBJECT = 32,
  ALIAS_PROBLEM = 33,
  INVALID_DN_SYNTAX = 34,
  ALIAS_DEREFERENCING_PROBLEM = 36,
  INAPPROPRIATE_AUTHENTICATION = 48,
  INVALID_CREDENTIALS = 49,
  INSUFFICIENT_ACCESS_RIGHTS = 50,
  BUSY = 51,
  UNAVAILABLE = 52,
  UNWILLING_TO_PERFORM = 53,
  LOOP_DETECT = 54,
  NAMING_VIOLATION = 64,
  OBJECT_CLASS_VIOLATION = 65,
  NOT_ALLOWED_ON_NON_LEAF = 66,
  NOT_ALLOWED_ON_RDN = 67,
  ENTRY_ALREADY_EXISTS = 68,
  OBJECT_CLASS_MODS_PROHIBITED = 69,
  AFFECTS_MULTIPLE_DSAS = 71,
  OTHER = 80,
}

export function getLDAPErrorMessage(code: number): string {
  const messages: Record<number, string> = {
    [LDAPErrorCodes.SUCCESS]: 'Success',
    [LDAPErrorCodes.OPERATIONS_ERROR]: 'Operations error',
    [LDAPErrorCodes.PROTOCOL_ERROR]: 'Protocol error',
    [LDAPErrorCodes.TIME_LIMIT_EXCEEDED]: 'Time limit exceeded',
    [LDAPErrorCodes.SIZE_LIMIT_EXCEEDED]: 'Size limit exceeded',
    [LDAPErrorCodes.COMPARE_FALSE]: 'Compare false',
    [LDAPErrorCodes.COMPARE_TRUE]: 'Compare true',
    [LDAPErrorCodes.AUTH_METHOD_NOT_SUPPORTED]: 'Auth method not supported',
    [LDAPErrorCodes.STRONG_AUTH_REQUIRED]: 'Strong auth required',
    [LDAPErrorCodes.REFERRAL]: 'Referral',
    [LDAPErrorCodes.ADMIN_LIMIT_EXCEEDED]: 'Admin limit exceeded',
    [LDAPErrorCodes.UNAVAILABLE_CRITICAL_EXTENSION]: 'Unavailable critical extension',
    [LDAPErrorCodes.CONFIDENTIALITY_REQUIRED]: 'Confidentiality required',
    [LDAPErrorCodes.SASL_BIND_IN_PROGRESS]: 'SASL bind in progress',
    [LDAPErrorCodes.NO_SUCH_ATTRIBUTE]: 'No such attribute',
    [LDAPErrorCodes.UNDEFINED_ATTRIBUTE_TYPE]: 'Undefined attribute type',
    [LDAPErrorCodes.INAPPROPRIATE_MATCHING]: 'Inappropriate matching',
    [LDAPErrorCodes.CONSTRAINT_VIOLATION]: 'Constraint violation',
    [LDAPErrorCodes.ATTRIBUTE_OR_VALUE_EXISTS]: 'Attribute or value exists',
    [LDAPErrorCodes.INVALID_ATTRIBUTE_SYNTAX]: 'Invalid attribute syntax',
    [LDAPErrorCodes.NO_SUCH_OBJECT]: 'No such object',
    [LDAPErrorCodes.ALIAS_PROBLEM]: 'Alias problem',
    [LDAPErrorCodes.INVALID_DN_SYNTAX]: 'Invalid DN syntax',
    [LDAPErrorCodes.ALIAS_DEREFERENCING_PROBLEM]: 'Alias dereferencing problem',
    [LDAPErrorCodes.INAPPROPRIATE_AUTHENTICATION]: 'Inappropriate authentication',
    [LDAPErrorCodes.INVALID_CREDENTIALS]: 'Invalid credentials',
    [LDAPErrorCodes.INSUFFICIENT_ACCESS_RIGHTS]: 'Insufficient access rights',
    [LDAPErrorCodes.BUSY]: 'Busy',
    [LDAPErrorCodes.UNAVAILABLE]: 'Unavailable',
    [LDAPErrorCodes.UNWILLING_TO_PERFORM]: 'Unwilling to perform',
    [LDAPErrorCodes.LOOP_DETECT]: 'Loop detect',
    [LDAPErrorCodes.NAMING_VIOLATION]: 'Naming violation',
    [LDAPErrorCodes.OBJECT_CLASS_VIOLATION]: 'Object class violation',
    [LDAPErrorCodes.NOT_ALLOWED_ON_NON_LEAF]: 'Not allowed on non-leaf',
    [LDAPErrorCodes.NOT_ALLOWED_ON_RDN]: 'Not allowed on RDN',
    [LDAPErrorCodes.ENTRY_ALREADY_EXISTS]: 'Entry already exists',
    [LDAPErrorCodes.OBJECT_CLASS_MODS_PROHIBITED]: 'Object class mods prohibited',
    [LDAPErrorCodes.AFFECTS_MULTIPLE_DSAS]: 'Affects multiple DSAs',
    [LDAPErrorCodes.OTHER]: 'Other error',
  };
  return messages[code] || 'Unknown error';
}
