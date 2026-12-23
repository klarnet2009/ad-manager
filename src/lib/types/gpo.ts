/**
 * Active Directory Group Policy Object Type Definitions
 */

export interface GPO {
  dn: string;           // Distinguished Name
  id: string;           // objectGUID as string
  cn: string;           // CN (folder name)
  displayName: string;  // Display name
  description: string;
  domain: string;
  path: string;         // gPCFileSysPath (SYSVOL path)
  version: number;      // versionNumber
  machineVersion: number;  // extracted from version
  userVersion: number;     // extracted from version
  flags: GPOFlags;
  functionalityVersion: number;
  // Setting categories configured by this GPO, resolved from the
  // gPCMachineExtensionNames / gPCUserExtensionNames CSE GUIDs (LDAP-only).
  machineSettings: string[];   // categories under the Computer Configuration scope
  userSettings: string[];      // categories under the User Configuration scope
  settingsCategories: string[]; // union of machine + user, de-duped and sorted
  createdAt: Date | null;
  modifiedAt: Date | null;
}

export enum GPOFlags {
  AllEnabled = 0,
  UserDisabled = 1,
  ComputerDisabled = 2,
  AllDisabled = 3,
}

export interface GPOLink {
  gpoDn: string;
  options: GPOLinkOptions;
  order: number;
}

export enum GPOLinkOptions {
  Enabled = 0,
  Disabled = 1,
  Enforced = 3,     // No Override
  WMI = 5,
}

export interface OUGPOLinks {
  ou: string;
  ouDisplayName: string;
  links: GPOLink[];
  blockedInheritance: boolean;
}

export interface UpdateGPOInput {
  displayName?: string;
  description?: string;
  flags?: GPOFlags;
}

export interface GPLink {
  gpoGuid: string;
  gpoDn: string;
  enabled: boolean;
  enforced: boolean;
  order: number;
}

export interface GPLinkParsed {
  links: GPLink[];               // Index 0 is link order 1, the highest precedence
  gPOptions: number;
  raw?: string | null;           // The gPLink value as read, to detect a concurrent change
}
