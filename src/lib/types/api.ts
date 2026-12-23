/**
 * API Type Definitions
 */

import type { CreateUserInput, UpdateUserInput } from './user';
import type { CreateGroupInput, UpdateGroupInput } from './group';

// API Response Types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: ApiError;
  message?: string;
}

export interface ApiError {
  code: string;
  message: string;
  details?: any;
}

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
  permissions: Permission[];
}

export enum Role {
  ADMIN = 'admin',
  OPERATOR = 'operator',
  READ_ONLY = 'read_only',
}

export interface Permission {
  id: string;
  resourceType: string;
  resourceId: string;
  accessLevel?: AccessLevel;
  grantedTo?: string;
}

export type AccessLevel = 'read' | 'write' | 'delete' | 'full';

// User API Types
export interface ListUsersParams extends PaginationParams {
  filter?: string;
  ou?: string;
  enabled?: boolean;
  department?: string;
  title?: string;
  company?: string;
  search?: string;
}

export interface CreateUserRequest extends CreateUserInput { }

export interface UpdateUserRequest extends UpdateUserInput { }

export interface ResetPasswordRequest {
  newPassword?: string;
  forceChangeOnNextLogin?: boolean;
  confirm?: boolean;
  confirmed?: boolean;
  reason?: string;
}

export interface ConfirmationRequest {
  confirm?: boolean;
  confirmed?: boolean;
  reason?: string;
}

export interface AddToGroupRequest {
  groupDn: string;
}

// Group API Types
export interface ListGroupsParams extends PaginationParams {
  filter?: string;
  groupType?: string;
  search?: string;
  ou?: string;
}

export interface CreateGroupRequest extends CreateGroupInput { }

export interface UpdateGroupRequest extends UpdateGroupInput { }

export interface AddMemberRequest {
  memberDn: string;
}

// Search Types
export interface SearchFilters {
  search?: string;
  department?: string;
  title?: string;
  company?: string;
  enabled?: boolean;
  groupType?: string;
  groupScope?: string;
}

export interface AdvancedSearchParams {
  baseDN?: string;
  filter: string;
  attributes?: string[];
  scope?: 'base' | 'one' | 'sub';
  sizeLimit?: number;
}

// Bulk Operations Types
export interface BulkOperation {
  type: 'create' | 'update' | 'delete' | 'enable' | 'disable';
  target: string; // DN or identifier
  data?: any;
}

export interface BulkOperationRequest {
  operations: BulkOperation[];
}

export interface BulkOperationResult {
  operation: BulkOperation;
  success: boolean;
  error?: string;
}

export interface BulkOperationResponse {
  results: BulkOperationResult[];
  total: number;
  succeeded: number;
  failed: number;
}

import type { AuditLogEntry } from './audit';
export type { AuditLogEntry };


export interface AuditLogParams extends PaginationParams {
  user?: string;
  action?: string;
  resourceType?: string;
  startDate?: Date;
  endDate?: Date;
}

// Statistics Types
export interface DashboardStats {
  domain?: string | null;
  directoryReachable?: boolean;
  totalUsers: number;
  enabledUsers: number;
  disabledUsers: number;
  totalGroups: number;
  securityGroups: number;
  distributionGroups: number;
  organizationalUnits?: number;
  recentActivity: ActivityEntry[];
  securityAlertCount?: number;
  securityAlerts?: Array<{
    id: string;
    timestamp: string;
    action: string;
    target: string;
  }>;
}

export interface ActivityEntry {
  id: string;
  timestamp: Date;
  user: string;
  action: string;
  resource: string;
}
