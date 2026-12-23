// Organizational Unit types for AD Manager

export interface OrganizationalUnit {
  id: string;
  dn: string; // Distinguished Name
  name: string;
  description: string;
  path: string; // Parent path
  parentDn: string | null;
  managedBy: string;
  gpoLinks: string[];
  children: OrganizationalUnit[];
  objectCount: {
    users: number;
    groups: number;
    computers: number;
    ous: number;
  };
  whenCreated: string;
  whenChanged: string;
  isProtected: boolean; // Protected from accidental deletion
}

export interface OUTreeNode {
  id: string;
  name: string;
  dn: string;
  type: 'domain' | 'ou' | 'container';
  children: OUTreeNode[];
  isExpanded: boolean;
  isLoading: boolean;
  hasChildren: boolean;
  objectCount?: {
    users: number;
    groups: number;
    computers: number;
  };
}

export interface CreateOURequest {
  name: string;
  parentDn: string;
  description?: string;
  managedBy?: string;
  isProtected?: boolean;
}

export interface UpdateOURequest {
  description?: string;
  managedBy?: string;
  isProtected?: boolean;
}

export interface MoveObjectRequest {
  objectDn: string;
  targetOuDn: string;
}

export interface OUContents {
  users: {
    id: string;
    displayName: string;
    samAccountName: string;
    enabled: boolean;
  }[];
  groups: {
    id: string;
    name: string;
    groupType: 'Security' | 'Distribution';
  }[];
  computers: {
    id: string;
    name: string;
    enabled: boolean;
  }[];
  ous: {
    id: string;
    name: string;
    dn: string;
  }[];
}
