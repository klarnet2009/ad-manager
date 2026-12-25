/**
 * API Type Definitions
 */

import type { GroupScopeName } from '../ldap/queries';
import type { AccountState } from '../utils/account-status';

/**
 * What went wrong, for programs. Every error answer has one as `code`; the text
 * in `error` is for people and may change.
 */
export type ErrorCode =
  | 'invalid'
  /** The request needs `confirm: true`. */
  | 'confirmation_required'
  /** A Tier-0 object: the request also needs its name in `confirmName`. */
  | 'name_required'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  /** Unlinking a policy: the link is gone already. */
  | 'not_linked'
  | 'name_taken'
  | 'rate_limited'
  /** The directory answered and refused the change. */
  | 'refused'
  /** The directory gave no answer to a change, so it may have been made. */
  | 'result_unknown'
  | 'directory_unavailable'
  | 'unavailable'
  | 'not_supported'
  | 'server_error';

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /**
   * True while the server is streaming the result set progressively and has
   * not yet seen the end — `total` is then a lower bound ("N+"), and
   * `totalPages` is provisional (always one past the current page).
   */
  totalIsEstimate?: boolean;
  /** True when the search has more results than the server reads: `total` is then that limit. */
  limited?: boolean;
  /** Marks for the rows before this page and for those up to its end. See `ListPage`. */
  order?: { before: string; after: string };
}

export interface PaginationParams {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

// Authentication Types
export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  user: SessionUser;
  token: string;
  expiresAt: Date;
}

export interface SessionUser {
  dn: string;
  samAccountName: string;
  displayName: string;
  email: string;
  role: Role;
  permissions: string[];
}

export enum Role {
  ADMIN = 'admin',
  OPERATOR = 'operator',
  READ_ONLY = 'read_only',
}

// User API Types
export interface ListUsersParams extends PaginationParams {
  filter?: string;
  /** Only accounts whose `accountState` is this. */
  status?: AccountState;
  ou?: string;
  enabled?: boolean;
  department?: string;
  title?: string;
  company?: string;
  search?: string;
}

// Group API Types
export interface ListGroupsParams extends PaginationParams {
  filter?: string;
  groupType?: string;
  groupScope?: GroupScopeName;
  search?: string;
  ou?: string;
}
