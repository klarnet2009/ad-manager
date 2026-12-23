/**
 * Query Keys
 * Centralized query key factory for consistent cache management
 */

export const queryKeys = {
  users: {
    all: ['users'] as const,
    list: (filters: Record<string, unknown>) => ['users', 'list', filters] as const,
    detail: (id: string) => ['users', 'detail', id] as const,
    groups: (id: string) => ['users', 'groups', id] as const,
  },
  groups: {
    all: ['groups'] as const,
    list: (filters: Record<string, unknown>) => ['groups', 'list', filters] as const,
    detail: (id: string) => ['groups', 'detail', id] as const,
    members: (id: string) => ['groups', 'members', id] as const,
    memberOf: (id: string) => ['groups', 'memberOf', id] as const,
  },
  computers: {
    all: ['computers'] as const,
    list: (filters: Record<string, unknown>) => ['computers', 'list', filters] as const,
    detail: (id: string) => ['computers', 'detail', id] as const,
  },
  ous: {
    all: ['ous'] as const,
    list: (filters: Record<string, unknown>) => ['ous', 'list', filters] as const,
    detail: (id: string) => ['ous', 'detail', id] as const,
    tree: () => ['ous', 'tree'] as const,
  },
  passwords: {
    all: ['passwords'] as const,
    expiring: (filters: Record<string, unknown>) => ['passwords', 'expiring', filters] as const,
  },
  audit: {
    all: ['audit'] as const,
    list: (filters: Record<string, unknown>) => ['audit', 'list', filters] as const,
    stats: (days: number) => ['audit', 'stats', days] as const,
  },
  search: {
    all: ['search'] as const,
    global: (query: string) => ['search', 'global', query] as const,
    advanced: (filters: Record<string, unknown>) => ['search', 'advanced', filters] as const,
  },
} as const;

export type QueryKeys = typeof queryKeys;
