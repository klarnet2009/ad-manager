import { z } from 'zod';
import { isDnInUserScopeRefine, parseDn } from '@/lib/utils/dn-scope';

// SamAccountName validation (max 20 chars, letters, numbers, spaces, dot, underscore, dash)
const samAccountNameSchema = z.string()
  .min(1, 'Username is required')
  .max(20, 'Username must not exceed 20 characters')
  .regex(/^[a-zA-Z0-9._ -]+$/, 'Username contains invalid characters');

const MAX_DN_LENGTH = 2048;

// Structural check, not a character whitelist: AD names may contain any
// character as long as the special ones are escaped.
export const dnSchema = z.string()
  .min(1, 'DN is required')
  .max(MAX_DN_LENGTH, 'DN too long')
  .refine((value) => parseDn(value) !== null, 'Not a valid DN');

// Object ID from a route path: a DN, or a plain name (never contains '=').
export const objectIdSchema = z.string()
  .min(1, 'ID is required')
  .max(MAX_DN_LENGTH, 'ID too long')
  .refine(
    (value) => (value.includes('=') ? parseDn(value) !== null : /^[^\u0000-\u001f\u007f]{1,256}$/.test(value)),
    'Not a valid DN or name'
  );

export const userIdSchema = objectIdSchema;

// Search parameter validation with length limit
export const searchParamSchema = z.string()
  .max(100, 'Search must not exceed 100 characters')
  .optional();

// Validate and throw if invalid
export function validateUserId(id: string): string {
  const result = userIdSchema.safeParse(id);
  if (!result.success) {
    throw new Error(`Invalid user ID: ${result.error.issues[0].message}`);
  }
  return result.data;
}

export function validateObjectId(id: string): string {
  const result = objectIdSchema.safeParse(id);
  if (!result.success) {
    throw new Error(`Invalid ID: ${result.error.issues[0].message}`);
  }
  return result.data;
}

export function validateSearchParam(search: string | null | undefined): string | undefined {
  if (!search) return undefined;
  const result = searchParamSchema.safeParse(search);
  if (!result.success) {
    throw new Error(`Invalid search: ${result.error.issues[0].message}`);
  }
  return result.data;
}

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // The limit is 1000 so that the org chart can load a full OU in one
  // request. UI listings default to 20.
  pageSize: z.coerce.number().int().min(1).max(1000).default(20),
});

// ── DN-scoped schemas ─────────────────────────────────────────────────────
// All DNs originating from request bodies/queries/paths must be (a) syntactically
// valid and (b) underneath `LDAP_BASE_DN`, outside the AD-internal containers. Without the scope check, an
// authenticated caller can traverse to the Configuration / Schema partitions
// or a sibling forest and mutate objects the app was never meant to touch.

export const scopedDnSchema = dnSchema.refine(isDnInUserScopeRefine, 'DN must be under LDAP_BASE_DN');

export const searchParamsSchema = z.object({
  search: z.string().max(100).optional(),
  filter: z.string().max(100).optional(),
  department: z.string().max(100).optional(),
  title: z.string().max(100).optional(),
  company: z.string().max(100).optional(),
  ou: scopedDnSchema.optional(),
  operatingSystem: z.string().max(100).optional(),
});

// Optional DN attribute (manager, managedBy): '' clears it, null means "not sent".
export const optionalDnAttributeSchema = z
  .union([z.literal(''), scopedDnSchema])
  .nullish()
  .transform((v) => v ?? undefined);

// ── Users: bulk + resolve ────────────────────────────────────────────────
// Checked by validateConfirmation() for deletes.
const bulkConfirmation = {
  confirm: z.boolean().optional(),
  confirmName: z.string().max(256).optional(),
  reason: z.string().max(500).optional(),
};

export const bulkUsersBodySchema = z.union([
  z.object({
    operation: z.enum(['enable', 'disable', 'delete', 'addToGroup', 'removeFromGroup', 'move']),
    users: z.array(scopedDnSchema).min(1, 'No users specified').max(200, 'Too many users in one batch'),
    groupDn: scopedDnSchema.optional(),
    targetOU: scopedDnSchema.optional(),
    ...bulkConfirmation,
  }).strict(),
  z.object({
    action: z.enum(['enable', 'disable', 'delete', 'addToGroup', 'removeFromGroup', 'move']),
    ids: z.array(scopedDnSchema).min(1, 'No users specified').max(200, 'Too many users in one batch'),
    groupDn: scopedDnSchema.optional(),
    targetOU: scopedDnSchema.optional(),
    ...bulkConfirmation,
  }).strict().transform(({ action, ids, ...rest }) => ({ operation: action, users: ids, ...rest })),
]);

export const bulkGroupsBodySchema = z.union([
  z.object({
    operation: z.enum(['delete']),
    groups: z.array(scopedDnSchema).min(1, 'No groups specified').max(200, 'Too many groups in one batch'),
    ...bulkConfirmation,
  }).strict(),
  z.object({
    action: z.enum(['delete']),
    ids: z.array(scopedDnSchema).min(1, 'No groups specified').max(200, 'Too many groups in one batch'),
    ...bulkConfirmation,
  }).strict().transform(({ action, ids, ...rest }) => ({ operation: action, groups: ids, ...rest })),
]);

export const resolveDnsBodySchema = z.object({
  dns: z.array(scopedDnSchema).min(1).max(200),
}).strict();

// ── Users: strict update whitelist (mass-assignment defence) ─────────────
// Limits the PUT body to the editable display/contact fields.
// Sensitive AD attributes (servicePrincipalName, userAccountControl,
// unicodePwd, msDS-*, objectSid, sAMAccountName) cannot be smuggled through
// because `.strict()` rejects unknown keys.
//
// The existing dashboard UI POSTs the full User row including UI-only fields
// (id, lastLogon, whenCreated, samAccountName, proxyAddresses) — we accept
// those as ignored extras so the form keeps working, but they are NOT passed
// to the LDAP layer.
// Every plain profile field below is `.nullish()` (accepts null OR undefined),
// not just `.optional()`. `getUser()`/`getUserBySamAccountName()` return
// `lastLogon` straight from `parseFileTime()`, which gives `null` for any
// account that has never logged on (or reads lastLogon=0 on the queried DC, a
// very common state). The dashboard's edit form sends the full fetched user
// object back on save, so these nulls must be accepted. `null` is normalized to
// `undefined` via `.transform()`, so the route (which checks `!== undefined`)
// treats it exactly like an absent field.
const nullishTrimmedString = (max: number) =>
  z.string().max(max).nullish().transform((v) => v ?? undefined);
const nullishBoolean = () => z.boolean().nullish().transform((v) => v ?? undefined);

export const updateUserBodySchema = z.object({
  givenName: nullishTrimmedString(512),
  sn: nullishTrimmedString(512),
  mail: nullishTrimmedString(512),
  telephoneNumber: nullishTrimmedString(512),
  mobile: nullishTrimmedString(512),
  title: nullishTrimmedString(512),
  department: nullishTrimmedString(512),
  company: nullishTrimmedString(512),
  description: nullishTrimmedString(512),
  displayName: nullishTrimmedString(512),
  physicalDeliveryOfficeName: nullishTrimmedString(512),
  streetAddress: nullishTrimmedString(512),
  l: nullishTrimmedString(512),
  st: nullishTrimmedString(512),
  postalCode: nullishTrimmedString(512),
  co: nullishTrimmedString(512),
  userPrincipalName: nullishTrimmedString(512),
  // manager must be a DN in scope when set; an empty string
  // means "clear the field", and an absent field must never clear it.
  manager: optionalDnAttributeSchema,
  // Account-control booleans (admin-only on the route layer). Nullish →
  // undefined so a stray null never silently flips an account-control bit.
  enabled: nullishBoolean(),
  passwordNeverExpires: nullishBoolean(),
  mustChangePassword: nullishBoolean(),
  // memberOf — caps + scope-check every DN. Nullish → undefined (NOT `[]`):
  // a stray null must mean "no membership change requested", never "clear
  // every group membership".
  memberOf: z.array(scopedDnSchema).max(500).nullish().transform((v) => v ?? undefined),
  // Membership changes as deltas. When either is present, memberOf is ignored.
  addGroups: z.array(scopedDnSchema).max(500).optional(),
  removeGroups: z.array(scopedDnSchema).max(500).optional(),
  // proxyAddresses — also bounded; same null-is-not-empty-array reasoning.
  proxyAddresses: z.array(z.string().max(512)).max(100).nullish().transform((v) => v ?? undefined),
  // UI-only echo fields. We strip them out of the LDAP update on the route
  // side, but accept them here so the existing form payload validates.
  // lastLogon in particular is often null (see above).
  id: nullishTrimmedString(512),
  samAccountName: nullishTrimmedString(512),
  lastLogon: nullishTrimmedString(64),
  whenCreated: nullishTrimmedString(64),
  pwdLastSet: nullishTrimmedString(64),
  accountExpires: nullishTrimmedString(64),
  userAccountControl: z.number().int().nullish().transform((v) => v ?? undefined),
}).strict();

// Keys above that must NEVER be forwarded to updateUser().
// Stripped explicitly on the route to keep the LDAP layer's surface narrow.
export const UPDATE_USER_UI_ONLY_FIELDS = [
  'id',
  'samAccountName',
  'lastLogon',
  'whenCreated',
  'pwdLastSet',
  'accountExpires',
  'userAccountControl',
] as const;

// ── Users: create ────────────────────────────────────────────────────────
export const createUserBodySchema = updateUserBodySchema
  .omit({
    addGroups: true, removeGroups: true,
    // Accepted on update only because the edit form sends them back.
    id: true, lastLogon: true, whenCreated: true, pwdLastSet: true, accountExpires: true, userAccountControl: true,
  })
  .extend({
    samAccountName: samAccountNameSchema,
    userPrincipalName: z.string().max(512).default(''),
    displayName: z.string().min(1, 'Display name is required').max(512),
    givenName: z.string().max(512).default(''),
    sn: z.string().max(512).default(''),
    password: z.string().min(1, 'Password is required').max(256),
  });

/** The local administrator has full control, and no domain policy applies to it. */
export const LOCAL_ADMIN_MIN_LENGTH = 12;

// ── Setup endpoints ──────────────────────────────────────────────────────
// The wizard stores these values as JSON in the data directory.
export const setupBodySchema = z.object({
  domain: z.string().regex(/^[A-Za-z0-9.\-]{1,253}$/, 'Invalid domain'),
  server: z.string().regex(/^[A-Za-z0-9.\-:]{1,253}$/, 'Invalid server'),
  username: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/, 'Invalid username'),
  password: z.string().min(1).max(512)
    .refine((s) => !/[\r\n]/.test(s), 'password must not contain newlines'),
  useSSL: z.boolean(),
  setupToken: z.string().max(256).optional(),
  enableDemoMode: z.boolean().optional(),
  localAdminUsername: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/, 'Invalid local admin username'),
  localAdminPassword: z.string()
    .min(LOCAL_ADMIN_MIN_LENGTH, `The password must have at least ${LOCAL_ADMIN_MIN_LENGTH} characters`)
    .max(512)
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Must contain at least one special character')
    .refine((s) => !/[\r\n]/.test(s), 'Password must not contain newlines'),
}).strict();

export const setupValidateBodySchema = z.object({
  domain: z.string().regex(/^[A-Za-z0-9.\-]{1,253}$/, 'Invalid domain'),
  server: z.string().regex(/^[A-Za-z0-9.\-:]{1,253}$/, 'Invalid server'),
  username: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/, 'Invalid username'),
  password: z.string().min(1).max(512)
    .refine((s) => !/[\r\n]/.test(s), 'password must not contain newlines'),
  useSSL: z.boolean(),
  setupToken: z.string().max(256).optional(),
}).strict();

// ── Clone group memberships ──────────────────────────────────────────────
export const cloneGroupsBodySchema = z.object({
  sourceUserSamAccountName: userIdSchema,
}).strict();

// ── GPO routes ───────────────────────────────────────────────────────────
export const gpoUpdateBodySchema = z.object({
  displayName: z.string().min(1).max(256).optional(),
  description: z.string().max(1024).optional(),
  flags: z.coerce.number().int().min(0).max(3).optional(),
}).strict();

export const gpoLinksBodySchema = z.object({
  targetDN: scopedDnSchema,
  enabled: z.boolean().optional(),
  enforced: z.boolean().optional(),
  order: z.coerce.number().int().min(0).max(1000).optional(),
}).strict();

// ── Audit query schemas ─────────────────────────────────────────────────
export const auditQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  source: z.enum(['auto', 'winrm', 'ldap']).default('auto'),
});

export const auditEventsQuerySchema = z.object({
  hours: z.coerce.number().int().min(1).max(720).default(24),
});

// ── Group member operations ─────────────────────────────────────────────
export const groupMemberBodySchema = z.object({
  memberDn: scopedDnSchema,
}).strict();

// ── Passkey rename (PATCH) ──────────────────────────────────────────────
export const passkeyRenameBodySchema = z.object({
  name: z.string().min(1).max(128),
}).strict();

// ── Client-side Modal & Page Form Validation Schemas ─────────────────────

export const userFormSchema = z.object({
  id: z.string().optional(),
  samAccountName: z.string()
    .min(1, 'Username is required')
    .max(20, 'Username must not exceed 20 characters')
    .regex(/^[a-zA-Z0-9._ -]+$/, 'Username contains invalid characters'),
  upnPrefix: z.string().max(128).optional(),
  upnSuffix: z.string().max(255).optional(),
  displayName: z.string().min(1, 'Display name is required').max(512),
  userPrincipalName: z.string().max(512).optional(),
  givenName: z.string().max(512).optional(),

  sn: z.string().max(512).optional(),
  mail: z.string().email('Please enter a valid email address').or(z.literal('')).optional(),
  password: z.string().optional(),
  confirmPassword: z.string().optional(),
  department: z.string().max(512).optional(),
  title: z.string().max(512).optional(),
  company: z.string().max(512).optional(),
  manager: z.string().max(512).optional(),
  telephoneNumber: z.string().max(512).optional(),
  mobile: z.string().max(512).optional(),
  streetAddress: z.string().max(512).optional(),
  l: z.string().max(512).optional(),
  st: z.string().max(512).optional(),
  postalCode: z.string().max(512).optional(),
  co: z.string().max(512).optional(),
  enabled: z.boolean().optional(),
  passwordNeverExpires: z.boolean().optional(),
  mustChangePassword: z.boolean().optional(),
  lastLogon: z.string().optional(),
  whenCreated: z.string().optional(),
}).refine((data) => {
  if (data.password && data.password !== data.confirmPassword) {
    return false;
  }
  return true;
}, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

export type UserFormData = z.infer<typeof userFormSchema>;

export const groupFormSchema = z.object({
  id: z.string().optional(),
  cn: z.string().optional(),
  name: z.string()
    .trim()
    .min(1, 'Group name is required')
    .max(256, 'Group name must not exceed 256 characters'),
  description: z.string().max(1024).optional(),
  groupType: z.enum(['Security', 'Distribution']),
  groupScope: z.enum(['Global', 'DomainLocal', 'Universal']),
  mail: z.string().email('Please enter a valid email').or(z.literal('')).optional(),
  managedBy: z.string().max(512).optional(),
  notes: z.string().max(2048).optional(),
  whenCreated: z.string().optional(),
  whenChanged: z.string().optional(),
});

export type GroupFormData = z.infer<typeof groupFormSchema>;

export const resetPasswordSchema = z.object({
  newPassword: z.string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Must contain at least one special character'),
  confirmPassword: z.string().min(1, 'Please confirm your password'),
  forceChangeOnNextLogin: z.boolean(),
}).refine((data) => data.newPassword === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

export type ResetPasswordFormData = z.infer<typeof resetPasswordSchema>;

export const setupFormSchema = z.object({
  domain: z.string().min(1, 'Domain is required').regex(/^[A-Za-z0-9.\-]{1,253}$/, 'Invalid domain name'),
  server: z.string().min(1, 'Server is required').regex(/^[A-Za-z0-9.\-:]{1,253}$/, 'Invalid server hostname or IP'),
  username: z.string().min(1, 'Username is required').regex(/^[A-Za-z0-9._-]{1,128}$/, 'Invalid username'),
  password: z.string().min(1, 'Password is required').max(512)
    .refine((s) => !/[\r\n]/.test(s), 'Password must not contain newlines'),
  useSSL: z.boolean(),
  setupToken: z.string().max(256).optional(),
  localAdminUsername: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/, 'Invalid local admin username'),
  localAdminPassword: z.string()
    .min(LOCAL_ADMIN_MIN_LENGTH, `The password must have at least ${LOCAL_ADMIN_MIN_LENGTH} characters`)
    .max(512)
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Must contain at least one special character')
    .refine((s) => !/[\r\n]/.test(s), 'Password must not contain newlines'),
  localAdminConfirm: z.string().min(1, 'Please confirm the password'),
}).refine((data) => data.localAdminPassword === data.localAdminConfirm, {
  message: 'Passwords do not match',
  path: ['localAdminConfirm'],
});

export type SetupFormData = z.infer<typeof setupFormSchema>;
