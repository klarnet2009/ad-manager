// Audit Log types for AD Manager

export type AuditAction = 
  | 'login'
  | 'logout'
  | 'login_failed'
  | 'login_success'
  | 'account_locked'
  | 'session_invalid'
  | 'user_created'
  | 'user_modified'
  | 'user_deleted'
  | 'user_enabled'
  | 'user_disabled'
  | 'user_password_reset'
  | 'user_password_changed'
  | 'user_unlocked'
  | 'group_created'
  | 'group_modified'
  | 'group_deleted'
  | 'group_member_added'
  | 'group_member_removed'
  | 'computer_created'
  | 'computer_modified'
  | 'computer_deleted'
  | 'computer_enabled'
  | 'computer_disabled'
  | 'computer_reset'
  | 'ou_created'
  | 'ou_modified'
  | 'ou_deleted'
  | 'ou_moved'
  | 'object_moved'
  | 'gpo_created'
  | 'gpo_modified'
  | 'gpo_deleted'
  | 'gpo_linked'
  | 'gpo_unlinked'
  | 'gpo_link_modified'
  | 'bulk_operation'
  | 'export'
  | 'import'
  | 'groups_cloned';

export type AuditObjectType = 'user' | 'group' | 'computer' | 'ou' | 'gpo' | 'system';

export type AuditSeverity = 'info' | 'warning' | 'error' | 'critical';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: AuditAction;
  objectType: AuditObjectType;
  objectName: string;
  objectDn?: string;
  performedBy: string;
  performedByDn?: string;
  ipAddress?: string;
  userAgent?: string;
  severity: AuditSeverity;
  details?: Record<string, any>;
  changes?: AuditChange[];
  success: boolean;
  errorMessage?: string;
}

export interface AuditChange {
  attribute: string;
  oldValue?: string;
  newValue?: string;
}

export interface AuditLogFilter {
  startDate?: string;
  endDate?: string;
  actions?: AuditAction[];
  objectTypes?: AuditObjectType[];
  performedBy?: string;
  objectName?: string;
  severity?: AuditSeverity[];
  success?: boolean;
}

export interface AuditStats {
  totalEvents: number;
  eventsByAction: Record<AuditAction, number>;
  eventsByObjectType: Record<AuditObjectType, number>;
  eventsBySeverity: Record<AuditSeverity, number>;
  recentFailures: number;
  topUsers: { user: string; count: number }[];
}
