/**
 * Cache keys. Everything read from Active Directory is under `['directory']`,
 * because one write can change several of these answers at once.
 */

export type ListKind = 'users' | 'groups' | 'computers' | 'passwords';

const objectKeys = <K extends 'users' | 'groups' | 'computers'>(kind: K) => ({
  all: ['directory', kind] as const,
  lists: ['directory', kind, 'list'] as const,
  list: (params: object) => ['directory', kind, 'list', params] as const,
  details: ['directory', kind, 'detail'] as const,
  detail: (id: string) => ['directory', kind, 'detail', id] as const,
  /** @deprecated Unmapped rows of the `useInfinite…` hooks. */
  rawList: (params: object) => ['directory', kind, 'raw', params] as const,
});

export const queryKeys = {
  directory: ['directory'] as const,
  users: objectKeys('users'),
  groups: objectKeys('groups'),
  computers: objectKeys('computers'),
  passwords: {
    all: ['directory', 'passwords'] as const,
    lists: ['directory', 'passwords', 'list'] as const,
    list: (params: object) => ['directory', 'passwords', 'list', params] as const,
    /** @deprecated Unmapped rows of `useInfiniteExpiringPasswords`. */
    rawList: (params: object) => ['directory', 'passwords', 'raw', params] as const,
  },
  ous: {
    all: ['directory', 'ous'] as const,
    tree: ['directory', 'ous', 'tree'] as const,
    contents: (dn: string) => ['directory', 'ous', 'contents', dn] as const,
  },
  gpos: {
    all: ['directory', 'gpos'] as const,
    list: ['directory', 'gpos', 'list'] as const,
    detail: (id: string) => ['directory', 'gpos', 'detail', id] as const,
    history: (id: string) => ['directory', 'gpos', 'history', id] as const,
    byOu: ['directory', 'gpos', 'by-ou'] as const,
  },
  dashboard: ['directory', 'dashboard'] as const,
  search: (kind: string, term: string, limit: number) => ['directory', 'search', kind, term, limit] as const,
  names: (dns: string[]) => ['directory', 'names', dns] as const,
  orgChart: (ou: string) => ['directory', 'org-chart', ou] as const,
  audit: {
    all: ['audit'] as const,
    lists: ['audit', 'list'] as const,
    list: (params: object) => ['audit', 'list', params] as const,
    detail: (id: string) => ['audit', 'detail', id] as const,
  },
  domain: {
    suffixes: ['domain', 'suffixes'] as const,
    passwordPolicy: ['domain', 'policy'] as const,
  },
  settings: {
    config: ['settings', 'config'] as const,
    passwordRules: ['settings', 'password-rules'] as const,
    diagnostics: ['settings', 'diagnostics'] as const,
  },
  passkeys: ['passkeys'] as const,
};
