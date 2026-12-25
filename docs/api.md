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
{ "error": "What went wrong", "code": "not_found", "requestId": "5b0e…" }
```

`error` is text for a person and may change. Programs read `code`. `field` names the value of the request that has to change, when that is known: a value that is not valid or too long, or with `name_taken` one of `samAccountName`, `userPrincipalName` and `displayName`. `requestId` is also in the `X-Request-ID` header and in the server log. Some group policy and OU link routes add `"success": false`.

| Status | `code` | Meaning |
|---|---|---|
| `400` | `invalid` | The request is not valid |
| `400` | `confirmation_required` | It needs `"confirm": true` |
| `400` | `name_required` | A Tier-0 object: it also needs `confirmName` |
| `400` | `refused` | The directory answered and refused the change |
| `400` | `result_unknown` | The directory did not answer a change, so it may have been made: read the object before you try again |
| `401` | `unauthorized` | No valid session |
| `403` | `forbidden` | Missing permission, or outside the configured scope |
| `404` | `not_found` | The object does not exist. Never used for a directory that does not answer |
| `409` | `name_taken` | Another object has this name, or another account this user principal name |
| `409` | `conflict` | Ambiguous name, or a setup conflict |
| `429` | `rate_limited` | See `Retry-After` |
| `500` | `server_error` | Anything else |
| `501` | `not_supported` | |
| `503` | `directory_unavailable` | A read: the directory did not answer |
| `503` | `unavailable` | Another source, such as WinRM, or the account check of a session |

A change that fails because the directory cannot be reached stays `400`, with `code` `directory_unavailable` when nothing was sent. The failed items of a bulk request have the same `code`.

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

Paginated lists return `{ items, total, page, pageSize, totalPages }`. `pageSize` is 1 to 1000 (default 20; the pages of the app use 100). `sortOrder` is `asc` or `desc`. While `totalIsEstimate` is `true`, `total` is a lower bound. Lists of users, groups, computers and expiring passwords end at 10000 rows: `total` is then 10000 and `limited` is `true`. Use `search` or the filters to reach the rest. The directory sorts, so that all pages of a list have the same order. A change in the directory can still move rows between two requests. These four lists therefore have `order: { before, after }`: when `order.before` of a page is not `order.after` of the page before it, rows can be missing, so read the list again from page 1. Sorted by `displayName`, an account without one stands where its `cn` belongs.

### Rate limits

Per signed-in account, per minute: 600 standard requests, 300 search requests (group list, computer list, OU list and contents), 120 writes. Requests without a valid session are counted by client address: 100, 30 and 50. Responses of limited routes carry `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`. Not every route is limited.

## Authentication

| Route | Notes |
|---|---|
| `POST /auth/login` (public) | `{ username, password }`. `username` may be `name`, `DOMAIN\name` or `name@domain` (a user principal name). Returns `{ user, expiresAt }` and sets the session cookie. `401` wrong credentials; `429` after 5 attempts per address or account (10, then 20 minutes; for the local administrator the account lock holds only for the address that failed); `503` directory unavailable. The local administrator uses the same route, and works only when AD is unreachable or has no account of that name |
| `POST /auth/logout` | Revokes the token and clears the cookies. What the browser stores for display, such as the theme, stays. Returns `{ success }`, with `csrfMismatch: true` if the CSRF token did not match |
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
| `GET /auth/webauthn/passkeys` | `{ passkeys }` of the signed-in account. `outdated` is `true` when the passkey no longer signs in, and `null` when AD did not tell when the password was set |
| `PATCH /auth/webauthn/passkeys/{id}` | `{ name }`, 1 to 128 characters, not only spaces |
| `DELETE /auth/webauthn/passkeys/{id}` | Removes your passkey |

## Users

| Route | Notes |
|---|---|
| `GET /users` | `page`, `pageSize`, `sortBy` (default `displayName`), `sortOrder`, `search`, `filter`, `department`, `title`, `company`, `ou`, `enabled`, `status` (`active`, `locked`, `expired` or `disabled`: the `accountState` of the rows) |
| `POST /users` | Create. `201` with the user and `warnings` |
| `GET /users/{id}` | One user |
| `PUT /users/{id}` | Update. `{ success, warnings }` |
| `DELETE /users/{id}` | Needs confirmation |
| `POST /users/{id}/enable`, `/disable` | Needs confirmation |
| `POST /users/{id}/reset-password` | Needs confirmation. See below |
| `POST /users/{id}/unlock` | `{ reason? }`. Ends a lockout. Same permission as a password reset. `{ success, wasLocked }` |
| `POST /users/{id}/move` | `{ newParentDn }`: an existing OU or container. `{ success, newDn }`; `404` when the place does not exist, `409` when it has an object with that name |
| `POST /users/{id}/clone-groups` | `{ sourceUserSamAccountName }`: add the source user's groups. `{ added, skipped, failed }` |
| `POST /users/bulk` | See below |
| `GET /users/expiring` | `days` (default 30), `expired` (`false` for passwords that still work, `true` for expired ones, both without it), `page`, `pageSize`, `search`, `sortBy` (default `daysUntilExpiry`), `sortOrder`. Without disabled and expired accounts, and without accounts whose password never expires. `daysUntilExpiry` counts whole days: negative after the end, and 0 for less than a day in both directions, so compare `passwordExpiresAt` to tell the two apart |
| `POST /users/resolve` | `{ dns: [...] }`, up to 200. `{ items }` |

Every user has `enabled`, `accountState` and `lockedAt`. `accountState` is one word: `disabled`, else `expired`, else `locked`, else `active`. `lockedAt` is the time of the lockout while the account is locked, also when it is disabled or expired, and `null` otherwise. It is absent when the service account may not read the lock state.

**Create** takes `samAccountName` (up to 20 characters, without a dot at the end), `displayName` (up to 64; it also becomes the name of the object, as in ADUC) and `password` (must meet the app password policy), plus optional `ou` (DN of an OU or container; the default is `LDAP_USERS_BASE`, or `CN=Users` for the domain root), `userPrincipalName`, `givenName`, `sn`, `memberOf` (group DNs), `enabled`, `mustChangePassword`, `passwordNeverExpires` and the profile fields below. Unknown and read-only fields (such as `accountExpires`) are rejected. By default the user must change the password at first sign-in. The name of the local administrator is refused. `409` with `name_taken` says whether the logon name or the object name is taken. Only an administrator may create or move an object into `OU=Domain Controllers`.

**Update** accepts `displayName`, `givenName`, `sn`, `userPrincipalName`, `mail`, `proxyAddresses` (the full list), `telephoneNumber`, `mobile`, `title`, `department`, `company`, `description`, `manager` (DN), `physicalDeliveryOfficeName`, `streetAddress`, `l`, `st`, `postalCode`, `co`, `enabled`, `mustChangePassword`, `passwordNeverExpires`, `accountExpiresAt` (ISO date and time when the account ends, `""` for never; same permission as `enabled`), and group changes as `addGroups` and `removeGroups` (group DNs). A full `memberOf` list is still accepted and is ignored when either delta is present. The read-only fields that `GET` returns (`accountExpires`, `userAccountControl`, `lastLogon`, `whenCreated`, `pwdLastSet`) are accepted and ignored.

A text can be as long as AD allows for its attribute, for example 64 characters for `department` and 1024 for `description`: the table is in `src/lib/utils/field-limits.ts`.

`warnings` lists what went wrong while the rest was saved: a group change that failed or whose result is not known, or a new object that was created but could not be read back, so that some of its values may be missing. For users it is empty on full success; `POST /groups` and `POST /ous` then leave it out. If nothing at all was saved, the answer is `400`.

**Reset password**: optional `newPassword`, and `forceChangeOnNextLogin` (default `true`). Without `newPassword`, the response holds the generated one in `newPassword`, only this once. It has 16 characters, or as many as the password rules of the app ask for. `forceChangeOnNextLogin` in the response is `false` for an account whose password never expires: AD does not enforce the change there, so it is not set. A new password does not end a lockout: `"unlock": true` does that too, and `unlocked` in the response says whether it worked. `warnings` lists why the person still cannot sign in (the account is disabled, expired or still locked). You cannot reset your own password here.

**Bulk**: `{ "action", "ids" }` (or `operation` and `users`), up to 200 DNs. Actions: `enable`, `disable`, `delete`, `addToGroup`, `removeFromGroup` (with `groupDn`), `move` (with `targetOU`). `delete` needs confirmation. Returns `{ results: [{ user, success, error?, code? }], summary: { total, success, failed } }` with `200` even when items fail.

## Groups

| Route | Notes |
|---|---|
| `GET /groups` | `page`, `pageSize`, `sortBy` (default `cn`), `sortOrder`, `search`, `filter`, `ou`, `groupType` (`security` or `distribution`), `groupScope` (`global`, `domain_local` or `universal`; `DomainLocal` works too). `memberCount` is the number of members. `memberIsPartial: true` marks a large group whose `member` and `memberCount` hold only the first part; `GET /groups/{id}` returns all of it. `hasPrimaryMembers: true` marks a group that is the primary group of some accounts: AD does not list these in `member` |
| `POST /groups` | `{ samAccountName, cn, groupType, groupScope, description?, managedBy?, ou? }`. `ou` is where the group is created; `404` when it does not exist. `groupType` and `groupScope` are numbers (AD `groupType` flags; scope 2 global, 4 domain local, 8 universal). `201` with the group, and `warnings` as for users |
| `GET /groups/{id}` | One group |
| `PUT /groups/{id}` | `{ description?, managedBy?, addMembers?, removeMembers? }`, the last two with up to 500 DNs each. `{ success, warnings }`: one warning for each member that was not changed. A member that is already as wanted counts as changed, but not an account whose primary group this is. `400` when nothing at all was saved |
| `DELETE /groups/{id}` | Needs confirmation |
| `GET /groups/{id}/members` | `{ members }`. `{id}` must be a DN. A member that cannot be read has type `unknown` |
| `POST /groups/{id}/members` | `{ memberDn }` |
| `DELETE /groups/{id}/members?memberDn=...` | Remove one member |
| `POST /groups/bulk` | `{ "action": "delete", "ids": [...], "confirm": true }`. Results as for users, keyed `group` |

## Computers

There is no route to create a computer.

| Route | Notes |
|---|---|
| `GET /computers` | `page`, `pageSize`, `sortBy` (default `cn`), `sortOrder`, `search` (also finds the operating system), `operatingSystem` (any part of the name; `Windows Server 2012` leaves out 2012 R2, and `Windows 8` leaves out 8.1), `kind` (`dc`, `server` or `workstation`, which is also a computer without an operating system), `enabled`, `ou` |
| `GET /computers/{id}` | One computer |
| `PUT /computers/{id}` | `{ description?, location?, managedBy? }`. A line break in the description or the location becomes a space |
| `DELETE /computers/{id}` | Needs confirmation. Domain controllers are refused |
| `POST /computers/{id}/enable`, `/disable` | |
| `POST /computers/{id}/move` | `{ newParentDn }`. As for users |
| `POST /computers/bulk` | `{ "action", "ids" }`, up to 200 DNs. Actions: `enable`, `disable`, `move` (with `targetOU`), `delete` (needs confirmation, refuses domain controllers). Results as for users, keyed `computer` |

## Organizational units

| Route | Notes |
|---|---|
| `GET /ous` | `{ items, total, baseDN }`. An OU has `dn`, `name`, `description`, `managedBy`, `whenCreated`, `whenChanged`, `blocksInheritance` and `linkedPolicies`: `[{ gpoId, gpoName, enabled, enforced, order }]`, only the links on the OU itself, order 1 first |
| `POST /ous` | `{ name, parentDn, description? }`. `201` with the OU, and `warnings` as for users |
| `GET /ous/{id}` | One OU; `{id}` is a DN |
| `PUT /ous/{id}` | `{ description? }` |
| `DELETE /ous/{id}` | Needs confirmation. Only an empty OU |
| `POST /ous/{id}/rename` | `{ newName }`. `{ success, newDn }`, the DN as the directory writes it |
| `POST /ous/{id}/move` | `{ newParentDn }`. `{ success, newDn }` |
| `GET /ous/contents?dn=...` | `{ users, groups, computers, ous, others, counts }`. Users have `accountState` and `lockedAt`. `others` are the objects of every other class, such as contacts: `[{ dn, name, objectClass }]`, with their number in `counts.other`. An OU that holds any of them cannot be deleted |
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
| `POST /gpo/{id}/links` | `{ targetDN, enabled?, enforced?, order?, onlyNew? }`; `order` 1 is the highest precedence. An existing link is changed, or with `onlyNew: true` refused with the code `conflict`. `201` with `{ success, data, warnings? }`, see below |
| `PATCH /gpo/{id}/links` | `{ targetDN, enabled?, enforced? }`. `{ success, data, warnings? }`, see below |
| `DELETE /gpo/{id}/links?targetDN=...` | Unlink |
| `GET /gpo/{id}/history` | Changes made in this app. Needs audit access |
| `POST /gpo`, `DELETE /gpo/{id}` | `501`: use the Group Policy Management Console |

After a change, `data` holds the policy or its links as read again. If only that read fails, the change is still saved: `data` is `null` and `warnings` says why.

## Audit, dashboard, diagnostics

| Route | Notes |
|---|---|
| `GET /audit` | See below. Needs audit access |
| `GET /audit/{id}` | One event of the app's own log. Needs audit access |
| `POST /audit/exports` | `{ list, count, filter?, groupDn? }`. Records that a list was saved as a file. `list` is `users`, `groups`, `computers`, `passwords`, `audit` or `members` (with `groupDn`). Needs the export permission (administrators and operators) |
| `GET /audit/events` | WinRM Security events, `hours` 1 to 720 (default 24). `{ items, total, dcCount, failedDcCount, hoursBack }`; `503` when WinRM is off, `500` when no domain controller answers. Needs audit access |
| `GET /dashboard/stats` | Counts (`totalComputers` and `organizationalUnits` are `null` when they could not be read), plus recent activity and alerts for those with audit access |
| `GET /diagnostics` | Admin. Connection pool and slow LDAP operations |
| `GET /ldap-debug` | Admin, development only; `404` in production |
| `GET /domains/password-policy` | Domain password policy |
| `GET /domains/suffixes` | UPN suffixes |
| `GET /domains/local-password-policy` | The app's password rules |
| `POST /domains/local-password-policy` | Admin. `{ minLength?, maxLength?, requireUppercase?, requireLowercase?, requireNumbers?, requireSpecialChars? }`. Lengths are whole numbers from 1 to 256, and the minimum cannot be above the maximum. A request that is refused changes nothing. `503` when AD cannot confirm the account of an AD session |
| `GET /health` (public) | Process liveness; does not contact AD |
| `POST /security/csp-report` (public) | Browser CSP reports, up to 8 KB. `204` |

**Audit log.** `GET /audit` returns the events of this app and the changes that others made in the directory (from AD itself, or from WinRM Security events). A directory change that an event of this app describes is left out: same object, within 10 seconds.

| Parameter | Meaning |
|---|---|
| `days` | 1 to 3650, default 30 |
| `from`, `to` | ISO date and time. With `from`, `days` is not used |
| `source` | `auto`, `ldap`, `winrm`, or `app` for only the events of this app |
| `action`, `objectType`, `severity` | One or more codes, separated by commas |
| `actor`, `search` | Part of the person's name; part of a name, DN or the details. Upper and lower case are the same |
| `dn` | The history of one object, also as the group, the member or the new place in an event, and under the DNs that it had before or after a move or rename in this app |
| `success` | `true` or `false` |
| `page`, `pageSize` | From 1; 1 to 1000, default 100 |

With `page`, the answer is `{ items, total, page, pageSize, totalPages, retentionDays, directoryScan }`. `retentionDays` is how long the log keeps events, and the answer goes no further back than that. `directoryScan` is `complete`, `limited` (AD returned only the first 500 changed objects), `failed` (some or all directory changes could not be read) or `skipped`. Without `page`, the answer is an array, newest first, with at most 5000 events of the app, and the headers `X-Audit-Retention-Days` and `X-Directory-Scan` (`failed` or `limited`).

An event has `id`, `timestamp`, `action`, `objectType`, `objectName`, `objectDn`, `performedBy`, `performedByDn`, `severity`, `success`, `details`, `errorMessage`, `reason`, `ipAddress` and `changes`: `{ attribute: { old, new } }`. A membership change also has `group` and `member`, each `{ dn, name }`; a move has `newDn`; a policy link has `linkedTo`; a copy of groups has `copiedFrom`, and one `group_member_added` event for each group. `currentDn` is where the object is now, when this app has moved or renamed it, or an OU above it, since the event; it is `null` when the object was deleted since. `performedBy` is the logon name with the display name in brackets, for example `o.operator (Olga Operator)`; events from before 2.0.1 hold only the display name. Enabling and disabling an account are always their own events, `user_enabled` and `user_disabled`. New password rules are a `settings_modified` event with the changed rules in `changes`. `login_failed` says in `details` when AD refuses the account in any case, because it is disabled, expired or locked or needs a new password.

## Setup

Open only until setup is complete, or with the operator's `SETUP_TOKEN`. In production the first setup needs the token printed in the server log (`401` without it).

| Route | Notes |
|---|---|
| `POST /setup/validate` | `{ domain, server, username, password, useSSL, verifyCertificate?, setupToken? }`. Test bind; saves nothing |
| `GET /setup/validate` | Any session; `404` without one. `{ appName, version, buildDate }`, and for administrators also `ldapUrl`, `ldapBaseDN`, `ldapBindDN`, `setupTokenConfigured` and `roleGroups`: `{ signIn, admin, operator }`, the groups as they are configured |
| `POST /setup` | The validate fields plus `localAdminUsername`, `localAdminPassword` (12 characters or more, upper, lower, digit, special), `publicUrl?`, `enableDemoMode?`. Saves the configuration and replaces the local administrator. `{ success, message, restartRequired }`; `409` for values fixed in the environment |
