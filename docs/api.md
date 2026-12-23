# API reference

All paths are under `/api`. The API serves the web interface; it has no separate API keys.

## Conventions

### Session

Sign-in sets the `__Host-ad-manager-session` cookie (`Secure`, `HttpOnly`, `SameSite=Strict`), so use HTTPS. Unless a route is marked **public**, it needs that cookie and answers `401` without a valid one.

Every changing request (`POST`, `PUT`, `PATCH`, `DELETE`, except `POST /users/resolve`) reads the AD account again and uses the role it has now. It answers `401` when the account is disabled, expired, locked or outside the sign-in groups, or when its password was changed after the sign-in or must be changed. When AD does not answer within 5 seconds, the role from the sign-in is used. Requests that only read are not checked again: they work until the token expires (`SESSION_MAX_AGE`). A session of the local administrator ends at once, also for reads, when that account is replaced or gets a new password.

### CSRF

`GET /api/auth/csrf` returns `{ "token" }` and sets a cookie. Send the token in the `x-csrf-token` header on every `POST`, `PUT`, `PATCH` and `DELETE`. Exempt: login, passkey sign-in, setup and the CSP report.

A changing request that a browser sends from another site or subdomain (`Sec-Fetch-Site` other than `same-origin` or `none`) gets `403` on every route except the CSP report. Clients that do not send this header are not affected.

### Errors

```json
{ "error": "What went wrong" }
```

Some group policy and OU link routes add `"success": false`. Statuses used: `400` invalid input or refused operation, `401`, `403` missing permission or out of scope, `404`, `409` ambiguous or taken name, or setup conflict, `429`, `500`, `501` not supported, `503` directory or event source unavailable.

### Identifiers and scope

An `ou` filter outside `LDAP_BASE_DN` gives `400`. `{id}` is a URL-encoded distinguished name or a name (`sAMAccountName`; also `cn` for groups and computers, `ou` for OUs on write routes). A name that matches several objects gives `409`. DNs must be under `LDAP_BASE_DN`; `CN=System`, `CN=Configuration`, `CN=Schema`, DNS partitions and child domains are refused.

### Roles and permissions

| Action | admin | operator | read-only |
|---|---|---|---|
| Read directory objects | yes | yes | yes |
| Create and edit users and groups, reset passwords, enable and disable | yes | yes | no |
| Edit, move, enable, disable computers | yes | yes | no |
| Bulk operations (two or more items) | yes | yes | no |
| Audit log | yes | yes | no |
| Delete anything | yes | no | no |
| Change group membership, account-control flags | yes | no | no |
| Manage OUs and group policies | yes | no | no |

Only an administrator may change **Tier-0** objects: privileged accounts and groups (also through nested membership), domain controllers, certificate authorities (`Cert Publishers`), accounts and servers trusted for Kerberos delegation, everyone who controls the domain through the permissions of its root object (for example accounts that may replicate password hashes), `ADMIN_GROUPS` and the bind account. If this cannot be checked, the object counts as Tier-0, with one exception: when the bind account may not read the permissions of the domain root, that part is skipped and the server log has a `[TIER0]` warning. Rights granted on other objects are **not** detected: see [SECURITY.md](../SECURITY.md).

Only an administrator may give a user a `userPrincipalName` that belongs to another account, or whose part before the `@` is the `sAMAccountName` of another account (`403`; the user's own `sAMAccountName` is allowed also when a computer has that name), or create a group whose `cn` another group in the domain has (`409`).

### Confirmation

Deletes (single and bulk), single-user enable and disable, and password reset need `"confirm": true` in the JSON body; `"reason"` (up to 500 characters) is optional and goes to the audit log. Deleting a Tier-0 user, group or computer also needs `"confirmName"` with its name, and Tier-0 objects cannot be deleted in a batch of two or more.

### Updates

Send only the fields that changed. An empty string clears the attribute. An absent field is left as it is.

### Lists

Paginated lists return `{ items, total, page, pageSize, totalPages }`. `pageSize` is 1 to 1000 (default 20). `sortOrder` is `asc` or `desc`. Lists of users, groups, computers and expiring passwords end at 10000 rows, and `total` is then 10000: use `search` or the filters to reach the rest.

### Rate limits

Per client address, per minute: 100 standard requests, 30 search requests (group list, computer list, OU list and contents), 50 writes. Responses of limited routes carry `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. Not every route is limited.

## Authentication

| Route | Notes |
|---|---|
| `POST /auth/login` (public) | `{ username, password }`. Returns `{ user, expiresAt }` and sets the session cookie. `401` wrong credentials; `429` after 5 attempts per address or account (10, then 20 minutes; for the local administrator the account lock holds only for the address that failed); `503` directory unavailable. The local administrator uses the same route, and works only when AD is unreachable or has no account of that name |
| `POST /auth/logout` | Revokes the token and clears the cookies. Returns `{ success }`, with `csrfMismatch: true` if the CSRF token did not match |
| `GET /auth/session` | `{ user, expiresAt }`, or `401` |
| `POST /auth/session` | Extends the session (CSRF required). Reads the account and role again. At most 8 hours after sign-in. `401`, or `503` when the account cannot be checked (the old session stays) |
| `GET /auth/csrf` (public) | `{ token }` |

### Passkeys

Device verification (PIN or biometrics) is required. Local administrators cannot use passkeys; read-only users cannot register one. A passkey stops working when the password of its account is changed or must be changed: sign in with the password and register it again.

| Route | Notes |
|---|---|
| `POST /auth/webauthn/authenticate/options` (public) | `{ options, sessionId }` |
| `POST /auth/webauthn/authenticate/verify` (public) | `{ sessionId, response }`. Sets the session cookie. `401` with `"code": "passkey_outdated"` when the password was set after the passkey was registered, or its date is not known |
| `POST /auth/webauthn/register/options` | WebAuthn creation options; `?promotion=1` prefers the platform authenticator. `403` for a session without an AD account, or when the password was set after the sign-in or its date is not known; `503` when AD cannot confirm the account |
| `POST /auth/webauthn/register/verify` | The browser's registration response. `{ verified }`. `403` and `503` as above |
| `GET /auth/webauthn/passkeys` | `{ passkeys }` of the signed-in account |
| `PATCH /auth/webauthn/passkeys/{id}` | `{ name }`, 1 to 128 characters |
| `DELETE /auth/webauthn/passkeys/{id}` | Removes your passkey |

## Users

| Route | Notes |
|---|---|
| `GET /users` | `page`, `pageSize`, `sortBy` (default `displayName`), `sortOrder`, `search`, `filter`, `department`, `title`, `company`, `ou`, `enabled` |
| `POST /users` | Create. `201` with the user and `warnings` |
| `GET /users/{id}` | One user |
| `PUT /users/{id}` | Update. `{ success, warnings }` |
| `DELETE /users/{id}` | Needs confirmation |
| `POST /users/{id}/enable`, `/disable` | Needs confirmation |
| `POST /users/{id}/reset-password` | Needs confirmation. See below |
| `POST /users/{id}/clone-groups` | `{ sourceUserSamAccountName }`: add the source user's groups. `{ added, skipped, failed }` |
| `POST /users/bulk` | See below |
| `GET /users/expiring` | `days` (default 30), `page`, `pageSize`, `search`, `sortBy` (default `daysUntilExpiry`), `sortOrder`. Without disabled and expired accounts, and without accounts whose password never expires |
| `POST /users/resolve` | `{ dns: [...] }`, up to 200. `{ items }` |

**Create** takes `samAccountName` (up to 20 characters), `displayName` and `password` (must meet the app password policy), plus optional `userPrincipalName`, `givenName`, `sn`, `memberOf` (group DNs), `enabled`, `mustChangePassword`, `passwordNeverExpires` and the profile fields below. Unknown and read-only fields (such as `accountExpires`) are rejected. By default the user must change the password at first sign-in. The name of the local administrator is refused.

**Update** accepts `displayName`, `givenName`, `sn`, `userPrincipalName`, `mail`, `proxyAddresses` (the full list), `telephoneNumber`, `mobile`, `title`, `department`, `company`, `description`, `manager` (DN), `physicalDeliveryOfficeName`, `streetAddress`, `l`, `st`, `postalCode`, `co`, `enabled`, `mustChangePassword`, `passwordNeverExpires`, and group changes as `addGroups` and `removeGroups` (group DNs). A full `memberOf` list is still accepted and is ignored when either delta is present. The read-only fields that `GET` returns (`accountExpires`, `userAccountControl`, `lastLogon`, `whenCreated`, `pwdLastSet`) are accepted and ignored.

`warnings` lists what went wrong while the rest was saved: a group change that failed or whose result is not known, or a new object that was created but could not be read back, so that some of its values may be missing. For users it is empty on full success; `POST /groups` and `POST /ous` then leave it out. If nothing at all was saved, the answer is `400`.

**Reset password**: optional `newPassword`, and `forceChangeOnNextLogin` (default `true`). Without `newPassword`, the response holds the generated one in `newPassword`, only this once. `forceChangeOnNextLogin` in the response is `false` for an account whose password never expires: AD does not enforce the change there, so it is not set. You cannot reset your own password here.

**Bulk**: `{ "action", "ids" }` (or `operation` and `users`), up to 200 DNs. Actions: `enable`, `disable`, `delete`, `addToGroup`, `removeFromGroup` (with `groupDn`), `move` (with `targetOU`). `delete` needs confirmation. Returns `{ results: [{ user, success, error? }], summary: { total, success, failed } }` with `200` even when items fail.

## Groups

| Route | Notes |
|---|---|
| `GET /groups` | `page`, `pageSize`, `sortBy` (default `cn`), `sortOrder`, `search`, `filter`, `ou`, `groupType` (`security` or `distribution`). `memberIsPartial: true` marks a large group whose `member` holds only the first part; `GET /groups/{id}` returns all of it |
| `POST /groups` | `{ samAccountName, cn, groupType, groupScope, description?, managedBy? }`. `groupType` and `groupScope` are numbers (AD `groupType` flags; scope 2 global, 4 domain local, 8 universal). `201` with the group, and `warnings` as for users |
| `GET /groups/{id}` | One group |
| `PUT /groups/{id}` | `{ description?, managedBy? }` |
| `DELETE /groups/{id}` | Needs confirmation |
| `GET /groups/{id}/members` | `{ members }`. `{id}` must be a DN. A member that cannot be read has type `unknown` |
| `POST /groups/{id}/members` | `{ memberDn }` |
| `DELETE /groups/{id}/members?memberDn=...` | Remove one member |
| `POST /groups/bulk` | `{ "action": "delete", "ids": [...], "confirm": true }`. Results as for users, keyed `group` |

## Computers

There is no route to create a computer.

| Route | Notes |
|---|---|
| `GET /computers` | `page`, `pageSize`, `sortBy` (default `cn`), `sortOrder`, `search`, `operatingSystem`, `enabled` |
| `GET /computers/{id}` | One computer |
| `PUT /computers/{id}` | `{ description?, location?, managedBy? }` |
| `DELETE /computers/{id}` | Needs confirmation. Domain controllers are refused |
| `POST /computers/{id}/enable`, `/disable` | |
| `POST /computers/{id}/move` | `{ newParentDn }` |

## Organizational units

| Route | Notes |
|---|---|
| `GET /ous` | `{ items, total, baseDN }` |
| `POST /ous` | `{ name, parentDn, description? }`. `201` with the OU, and `warnings` as for users |
| `GET /ous/{id}` | One OU; `{id}` is a DN |
| `PUT /ous/{id}` | `{ description? }` |
| `DELETE /ous/{id}` | Needs confirmation. Only an empty OU |
| `POST /ous/{id}/rename` | `{ newName }`. `{ success, newDn }` |
| `POST /ous/{id}/move` | `{ newParentDn }`. `{ success, newDn }` |
| `GET /ous/contents?dn=...` | `{ users, groups, computers, ous, counts }`. |
| `GET /ous/{id}/gpo-links` | `{ success, data: [{ gpoId, gpoName, policyType, enabled, enforced, priority }] }`; priority 1 wins |
| `PUT /ous/{id}/gpo-links` | Array of `{ gpoId, enabled?, enforced?, priority? }` |
| `GET /ous/gpo-overview` | All links grouped by target |

## Group policy

Changing needs the policy permission (administrators only).

| Route | Notes |
|---|---|
| `GET /gpo` | `{ success, items, total }`. `gpoLinks` of an item is `null` when the links could not be read |
| `GET /gpo/{id}` | One policy; `{id}` is its GUID. `gpoLinks` as above |
| `PUT /gpo/{id}` | `{ displayName?, description?, flags? }`; flags 0 to 3 (which halves are disabled). `{ success, data, warnings? }`, see below |
| `GET /gpo/{id}/links` | `{ success, data }` |
| `POST /gpo/{id}/links` | `{ targetDN, enabled?, enforced?, order? }`; `order` 1 is the highest precedence. `201` with `{ success, data, warnings? }`, see below |
| `PATCH /gpo/{id}/links` | `{ targetDN, enabled?, enforced? }`. `{ success, data, warnings? }`, see below |
| `DELETE /gpo/{id}/links?targetDN=...` | Unlink |
| `GET /gpo/{id}/history` | Changes made in this app. Needs audit access |
| `POST /gpo`, `DELETE /gpo/{id}` | `501`: use the Group Policy Management Console |

After a change, `data` holds the policy or its links as read again. If only that read fails, the change is still saved: `data` is `null` and `warnings` says why.

## Audit, dashboard, diagnostics

| Route | Notes |
|---|---|
| `GET /audit` | `days` 1 to 365 (default 30), `source` `auto`, `winrm` or `ldap`. An array, newest first: the app's log (newest 5000 rows) plus directory changes or WinRM events. The header `X-Directory-Scan: failed` says that some or all of the latter could not be read. `performedBy` is the logon name with the display name in brackets, for example `o.operator (Olga Operator)`; rows from before 2.0.1 hold only the display name. Needs audit access |
| `GET /audit/events` | WinRM Security events, `hours` 1 to 720 (default 24). `{ items, total, dcCount, failedDcCount, hoursBack }`; `503` when WinRM is off, `500` when no domain controller answers. Needs audit access |
| `GET /dashboard/stats` | Counts, plus recent activity and alerts for those with audit access |
| `GET /diagnostics` | Admin. Connection pool and slow LDAP operations |
| `GET /ldap-debug` | Admin, development only; `404` in production |
| `GET /domains/password-policy` | Domain password policy |
| `GET /domains/suffixes` | UPN suffixes |
| `GET /domains/local-password-policy` | The app's password rules |
| `POST /domains/local-password-policy` | Admin. `{ minLength?, maxLength?, requireUppercase?, requireLowercase?, requireNumbers?, requireSpecialChars? }`. `503` when AD cannot confirm the account of an AD session |
| `GET /health` (public) | Process liveness; does not contact AD |
| `POST /security/csp-report` (public) | Browser CSP reports, up to 8 KB. `204` |

## Setup

Open only until setup is complete, or with the operator's `SETUP_TOKEN`. In production the first setup needs the token printed in the server log (`401` without it).

| Route | Notes |
|---|---|
| `POST /setup/validate` | `{ domain, server, username, password, useSSL, verifyCertificate?, setupToken? }`. Test bind; saves nothing |
| `GET /setup/validate` | Admin; `404` otherwise. `{ appName, version, buildDate, ldapUrl, ldapBaseDN, ldapBindDN, setupTokenConfigured }` |
| `POST /setup` | The validate fields plus `localAdminUsername`, `localAdminPassword` (8 characters or more, upper, lower, digit, special), `publicUrl?`, `enableDemoMode?`. Saves the configuration and replaces the local administrator. `{ success, message, restartRequired }`; `409` for values fixed in the environment |
