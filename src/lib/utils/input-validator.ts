import { z } from 'zod';
import { isDnInUserScopeRefine, MAX_DN_LENGTH, parseDn } from '@/lib/utils/dn-scope';
import { FIELD_LIMITS, type LimitedField } from '@/lib/utils/field-limits';

// SamAccountName validation (max 20 chars, letters, numbers, spaces, dot, underscore, dash)
const samAccountNameSchema = z.string()
  .min(1, 'Username is required')
  .max(FIELD_LIMITS.samAccountName, 'Username must not exceed 20 characters')
  .regex(/^[a-zA-Z0-9._ -]+$/, 'Username contains invalid characters')
  .regex(/[^.]$/, 'A username cannot end with a dot');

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

const groupScopeSchema = z.string()
  .transform((value) => value.replace(/_/g, '').toLowerCase())
  .pipe(z.enum(['global', 'domainlocal', 'universal']))
  .transform((value) => (value === 'domainlocal' ? 'domain_local' : value));

export const searchParamsSchema = z.object({
  search: z.string().max(100).optional(),
  filter: z.string().max(100).optional(),
  department: z.string().max(100).optional(),
  title: z.string().max(100).optional(),
  company: z.string().max(100).optional(),
  ou: scopedDnSchema.optional(),
  operatingSystem: z.string().max(100).optional(),
  status: z.enum(['active', 'locked', 'expired', 'disabled']).optional(),
  groupScope: groupScopeSchema.optional(),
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

/** For the move of a user, a computer or an OU. */
export const moveBodySchema = z.object({
  newParentDn: scopedDnSchema,
}).strict();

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
// (id, lastLogon, whenCreated, samAccountName) — we accept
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
/** Text of one attribute, as long as AD allows. */
const limitedString = (field: LimitedField) =>
  z.string().max(FIELD_LIMITS[field], `${field}: at most ${FIELD_LIMITS[field]} characters`);
const nullishAttribute = (field: LimitedField) => limitedString(field).nullish().transform((v) => v ?? undefined);
const nullishBoolean = () => z.boolean().nullish().transform((v) => v ?? undefined);

export const updateUserBodySchema = z.object({
  givenName: nullishAttribute('givenName'),
  sn: nullishAttribute('sn'),
  mail: nullishAttribute('mail'),
  telephoneNumber: nullishAttribute('telephoneNumber'),
  mobile: nullishAttribute('mobile'),
  title: nullishAttribute('title'),
  department: nullishAttribute('department'),
  company: nullishAttribute('company'),
  description: nullishAttribute('description'),
  displayName: nullishAttribute('displayName'),
  physicalDeliveryOfficeName: nullishAttribute('physicalDeliveryOfficeName'),
  streetAddress: nullishAttribute('streetAddress'),
  l: nullishAttribute('l'),
  st: nullishAttribute('st'),
  postalCode: nullishAttribute('postalCode'),
  co: nullishAttribute('co'),
  userPrincipalName: nullishAttribute('userPrincipalName'),
  // manager must be a DN in scope when set; an empty string
  // means "clear the field", and an absent field must never clear it.
  manager: optionalDnAttributeSchema,
  // Account-control booleans (admin-only on the route layer). Nullish →
  // undefined so a stray null never silently flips an account-control bit.
  enabled: nullishBoolean(),
  passwordNeverExpires: nullishBoolean(),
  mustChangePassword: nullishBoolean(),
  // When the account ends: an instant, or '' for never. `accountExpires` is only
  // an echo of what GET returns, so it cannot be the field that changes it.
  accountExpiresAt: z
    .union([z.literal(''), z.iso.datetime({ offset: true, error: 'Use an ISO date and time, such as 2026-12-31T22:00:00Z' })])
    .refine((value) => value === '' || (value >= '1970-01-02' && value < '3000'), 'The end date must be between 1970 and 2999')
    .optional(),
  // memberOf — caps + scope-check every DN. Nullish → undefined (NOT `[]`):
  // a stray null must mean "no membership change requested", never "clear
  // every group membership".
  memberOf: z.array(scopedDnSchema).max(500).nullish().transform((v) => v ?? undefined),
  // Membership changes as deltas. When either is present, memberOf is ignored.
  addGroups: z.array(scopedDnSchema).max(500).optional(),
  removeGroups: z.array(scopedDnSchema).max(500).optional(),
  // proxyAddresses — also bounded; same null-is-not-empty-array reasoning.
  proxyAddresses: z.array(limitedString('proxyAddresses')).max(100).nullish().transform((v) => v ?? undefined),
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
    accountExpiresAt: true,
  })
  .extend({
    samAccountName: samAccountNameSchema,
    userPrincipalName: limitedString('userPrincipalName').default(''),
    // It is also the name of the object, like "Full name" in ADUC, and AD allows 64 characters there.
    displayName: z.string().trim()
      .min(1, 'Display name is required')
      .max(FIELD_LIMITS.cn, 'The display name of a new account can have at most 64 characters')
      .regex(/^[^\u0000-\u001f\u007f\u2028\u2029]+$/, 'The display name contains an invalid character'),
    /** Where to create the account. Default: the configured search base for users. */
    ou: scopedDnSchema.optional(),
    givenName: limitedString('givenName').default(''),
    sn: limitedString('sn').default(''),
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
  sourceUserSamAccountName: objectIdSchema,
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
  onlyNew: z.literal(true).optional(),
}).strict();

// ── Audit query schemas ─────────────────────────────────────────────────
/** "a,b" in a query string. */
const codeListSchema = z.string().max(500).regex(/^[a-z_]+(,[a-z_]+)*$/, 'Use codes separated by commas')
  .transform((value) => value.split(','));
const instantSchema = z.iso.datetime({ offset: true, error: 'Use an ISO date and time, such as 2026-12-23T00:00:00Z' })
  .transform((value) => new Date(value));

export const auditQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(3650).default(30),
  /** With `from`, `days` is not used. */
  from: instantSchema.optional(),
  to: instantSchema.optional(),
  source: z.enum(['auto', 'winrm', 'ldap', 'app']).default('auto'),
  /** With `page`, the answer is an object with one page; without it, an array. */
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(1000).default(100),
  search: z.string().trim().max(100).optional(),
  actor: z.string().trim().max(100).optional(),
  dn: dnSchema.optional(),
  action: codeListSchema.optional(),
  objectType: codeListSchema.optional(),
  severity: codeListSchema.optional(),
  success: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
}).refine(({ from, to }) => !from || !to || from <= to, 'The start of the range is after its end');

/** What was exported, for the audit log. The browser makes the file itself. */
export const auditExportBodySchema = z.object({
  list: z.enum(['users', 'groups', 'computers', 'passwords', 'audit', 'members']),
  count: z.number().int().min(0).max(1_000_000),
  /** The filters of the list, as the person saw them. */
  filter: z.string().max(500).optional(),
  /** For `members`: the group. */
  groupDn: scopedDnSchema.optional(),
}).strict().refine(({ list, groupDn }) => (list === 'members') === !!groupDn, 'Give the group for a list of members, and only then');

export const auditEventsQuerySchema = z.object({
  hours: z.coerce.number().int().min(1).max(720).default(24),
});

// ── Group member operations ─────────────────────────────────────────────
export const groupMemberBodySchema = z.object({
  memberDn: scopedDnSchema,
}).strict();

// ── Passkey rename (PATCH) ──────────────────────────────────────────────
export const passkeyRenameBodySchema = z.object({
  name: z.string().trim().min(1).max(128),
}).strict();

// ── Client-side Modal & Page Form Validation Schemas ─────────────────────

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
  localAdminConfirm: z.string().min(1, 'Repeat the password'),
}).refine((data) => data.localAdminPassword === data.localAdminConfirm, {
  message: 'Passwords do not match',
  path: ['localAdminConfirm'],
});

export type SetupFormData = z.infer<typeof setupFormSchema>;
