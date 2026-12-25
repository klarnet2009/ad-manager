# Changelog

## 2.1.0 (2026-12-25)

A new interface, and the everyday jobs that were missing. The API stays compatible, apart from the points under "Before you upgrade".

### Before you upgrade

- **Back up the data directory.** The database is updated at the first start. A copy of the old file is kept beside it, and 2.0.x cannot open the updated one.
- **Never set `AUDIT_LOG_RETENTION_DAYS` to 0.** Earlier versions then deleted the whole audit log. Now only whole numbers of 1 or more are accepted, for this and for `DIAGNOSTICS_RETENTION_DAYS`, and production does not start with anything else.
- **Check `SESSION_MAX_AGE`.** Only whole numbers of 60000 (one minute) or more are accepted, and production does not start with anything else. Earlier versions started and then refused every sign-in.
- **New users** get their display name as object name (CN) instead of the logon name. Scripts that create users: a name that is taken answers `409`.
- **Scripts that read the API:** a failed read now answers `503` when the directory does not respond and `404` only when the object does not exist. Every error has a `code`.

### Added

- Locked accounts are shown in lists, search and on the home page, and can be unlocked. A password reset unlocks the account by default and warns when it is disabled or expired.
- New users are created in an OU that you choose, with logon name and address filled in from the name, a generated password, and groups copied from a colleague.
- Move users and computers to another OU, one or many. Set the end date of an account.
- Disable, enable, move and delete computers in the interface. Create, edit, move and delete organizational units.
- Add and remove group members in one step, and export the members of a group.
- Export users, and always the whole filtered list instead of the rows that were loaded.
- The audit log shows values before and after a change, group and member names, any date range within the retention, and the history of a person or an object. Enabling and disabling an account are events of their own.
- Group Policies by policy or by OU on one page. Changes to a link can be undone.
- Settings show who has which role and what each role may do.
- Sign in with `name`, `DOMAIN\name` or `name@domain`.

### Changed

- Users, groups, computers, policies and audit events open in a panel beside the list. The list stays usable, and the arrow keys move to the next object.
- Search, filters, sorting and the open object are part of the address, so Back, reload and shared links work.
- Lists have rows of one height, open with a click anywhere in the row, and work from the keyboard: arrows, Enter, Space, `/`.
- Navigation, search and account are in the sidebar. Passkeys are in the account menu.
- Enabling, disabling, unlocking and moving run at once; all but unlocking can be undone. Irreversible and Tier-0 actions still ask.
- Request limits count per signed-in person instead of per address.
- The interface uses the Geist typeface, which is part of the application. Nothing is loaded from the internet.

### Fixed

- "Sign in with a passkey" works. Before, the button could always answer "A request is already pending".
- Passkeys work in the Docker image at `http://localhost`, the address that the setup and the README allow.
- After signing in, a link opens with its search, filters and open object.
- The audit log records changes of the password rules, records a sign-out once, and names the state of an account (disabled, expired, locked) when that is why a sign-in was refused.
- Password forms follow the password rules that are switched on, count the same special characters as the server, and generate passwords of an allowed length.
- A value that is too long, or a sign-in name that is in use, is marked at its field with the reason.
- A new email address also becomes the primary mail alias, and SIP and X500 entries stay as they are.
- A group that is the primary group of accounts no longer says that it has no members.
- Lists, CSV files and "Select all" no longer miss objects when somebody changes the directory while they are read.
- Unsaved input is no longer lost when you open the search, press Escape or go to another object.
- Password expiry is shown as unknown while the policy cannot be read, not as "Never".
- "Link to OU" can no longer overwrite an existing link by accident.
- Errors appear in the window they belong to and can be dismissed there.
- The log names requests that are really slow (`SLOW_REQUEST_MS`).

### Known issues

- Group policies cannot be created or deleted, and links to AD sites are not read.
- Containers such as `CN=Users` are not in the tree of organizational units.
- Password expiry follows the default domain policy, not fine-grained password policies.
- When Windows events are read from domain controllers (`ENABLE_WINRM`), missing rights to the Security log look the same as "no events".
- Tested against a Samba 4 domain controller. Try it on a test OU of your Windows Server domain before you rely on it.

## 2.0.1 (2026-12-23)

This release strengthens sign-in, sessions and the protection of privileged objects; upgrade from 2.0.0 as soon as possible.

### Security

- A changing request reads the AD account again and uses its present state and role. A password change ends older sessions and passkeys.
- A new passkey is registered only after AD has confirmed the account and its password.
- The protection of privileged (Tier-0) objects also covers accounts and servers trusted for Kerberos delegation, certificate authorities (`Cert Publishers`), and accounts and groups that control the domain through the permissions of its root.
- Operators cannot give a user the sign-in name of another account, or create a group with a name that is in use. Nobody can create an AD user with the name of the local administrator.
- The lockout of the local administrator holds only for the address that failed. A successful sign-in clears only the failures of its own account.
- Changing requests that a browser sends from another site or subdomain are refused.
- A malformed `IP_ALLOWLIST` entry matches nothing.
- The audit log names people by their logon name. Control characters no longer reach the audit lines in the server log.
- CSV export neutralizes formulas also after a separator or line break inside a value.
- Very long paths, names and lists use a bounded amount of time and memory.

### What you will notice

- **Passkeys:** a passkey that is older than the last password change of its account stops working with this update. Sign in with the password and register it again, also after every later password change. Passkeys cannot be registered while the directory is unavailable.
- **Sessions:** a session ends at the next change or session refresh after a password change, when the account is disabled, or when it leaves the sign-in groups. A changed role applies at the next change. Reading stays possible until the session expires. A new local administrator signs the old one out at once.
- **More objects are Tier-0.** Operators get "Only an administrator may change privileged (Tier-0) accounts and groups" for them, and administrators must type the name to delete one. A `[TIER0]` warning in the log means that the bind account cannot read the permissions of the domain root.
- **Operators** cannot set a `userPrincipalName` that belongs to another account, or whose part before the `@` is the logon name of another account, and cannot create a group whose name another group in the domain has. An administrator can.
- **`IP_ALLOWLIST`:** an entry with an empty or non-decimal prefix, such as `192.168.10.0/`, now matches nothing. Correct such entries before you upgrade, or you may lock yourself out. The log names them at start.
- **Lists** of users, groups, computers and expiring passwords end at 10000 rows. Use search or filters to reach the rest.
- **Audit log:** people appear as `logon (Display Name)`. Older rows keep the display name, so one person can appear twice in the filter until those rows expire.
- **Group settings:** the log warns at start about each group in `ADMIN_GROUPS`, `OPERATOR_GROUPS` and `ALLOWED_LOGIN_GROUPS` that is set by a plain name. Use the SID or full DN.
- **Password reset:** "must change password at next logon" is not set for an account whose password never expires, because AD does not enforce it there.
- Signing out no longer removes cookies of other applications in the same domain.

## 2.0.0 (2026-12-23)

The first public release. It fixes security defects present in earlier versions, including ones that allow unauthorized access to directory data and escalation of privileges. Upgrade as soon as possible. Configuration changes are breaking.

### Security

- Read routes of the API require a verified session.
- Operators can no longer change privileged (Tier-0) accounts, groups, domain controllers or group policies, directly or through nested membership.
- The setup wizard closes after the first setup, needs a setup token in production, and refuses plaintext LDAP there. LDAPS certificates are verified unless you turn this off.
- Client addresses are taken from forwarded headers only behind a configured number of trusted proxies, so `IP_ALLOWLIST` and sign-in limits cannot be bypassed with a forged header.
- Sign-in lockout holds under parallel requests. Session refresh needs a CSRF token and reads the account again; it is limited to 8 hours.
- Passkeys require user verification, are bound to the account's SID, and are refused for disabled, expired or locked accounts.
- Allowed and role groups are matched by DN, SID or unique name, not by any group that happens to carry the name.
- DN scope checks are structural, so protected containers cannot be reached by another spelling.
- New users are created disabled until their password is set, and no longer allow an empty password.
- Deletes need explicit confirmation on the server. Writes and their failures are audited with the person, DN and address.
- CSV export neutralizes spreadsheet formulas.

### Breaking changes and upgrade steps

Do these in order.

1. **Back up** the data directory (`/app/data` volume) and your current configuration, including any `.env.local`. In Docker, a file written by the old setup wizard is inside the container and is lost when the container is rebuilt: copy it out first (`docker compose cp ad-manager:/app/.env.local ./.env.local.backup`).
2. **Set the LDAP values explicitly.** `docker-compose.yml` has no defaults any more: set `LDAP_URL`, `LDAP_BASE_DN`, `LDAP_BIND_DN`, `LDAP_BIND_PASSWORD` and `LDAP_SEARCH_BASE`. Production does not start with `LDAP_URL` but no `LDAP_SEARCH_BASE`, or with `ldap://`. Also set `NEXTAUTH_URL` (or `ALLOWED_HOSTS`); compose no longer has defaults for these or `extra_hosts`. If `LDAP_URL` is missing, the app opens the setup wizard; where a local administrator already exists, the wizard stays closed unless `SETUP_TOKEN` is set.
3. **Certificates are verified.** For a private or self-signed AD certificate, mount the CA and set `NODE_EXTRA_CA_CERTS` (see the README). An `.env.local` written by the old wizard still contains `LDAP_REJECT_UNAUTHORIZED=false`; change it yourself.
4. **Proxy and port.** Serve the app over HTTPS. The container port is published on `127.0.0.1` only (`AD_MANAGER_BIND` changes that). Set `TRUSTED_PROXY_HOPS`, usually `1`. `X-Real-IP` is ignored and loopback is no longer exempt from `IP_ALLOWLIST`.
5. **Group names.** In `ALLOWED_LOGIN_GROUPS`, `ADMIN_GROUPS` and `OPERATOR_GROUPS`, a name that matches no group or several groups is ignored. Use the DN or SID, with `;` between DNs.
6. **Start the new version** and sign in. Old sessions cannot be extended, so users sign in again.
7. **Register passkeys again.** All existing passkeys stop working.
8. **Check accounts created by earlier versions.** They may still allow an empty password ("password not required"). This update does not change them. Find them with `(&(objectCategory=person)(objectClass=user)(userAccountControl:1.2.840.113556.1.4.803:=32))`.

Also changed:

- Creating and deleting group policies returns `501`. Use the Group Policy Management Console.
- GPO link order now matches that console: 1 is the highest precedence. Check scripts that send an order.
- API: deletes and single-user enable and disable need `confirm: true`; Tier-0 deletes also need `confirmName`. An empty string clears an attribute. User create rejects unknown fields and weak passwords. `userCannotChangePassword` is removed.
- Operators can no longer clone group membership.
- The local administrator can sign in only when AD is unreachable or has no account of that name.
- `ENABLE_BULK_OPERATIONS=false` is now enforced by the server.
- A new user must change the password at first sign-in by default.

### Fixed

- The setup wizard's configuration survives a container rebuild, and passwords with `#` or `$` are kept intact.
- Clearing a field removes the attribute in AD; saving no longer changes the password-change or enabled state unasked.
- Partial group changes are reported instead of shown as success.
- First link on an OU and removal of the last link work; link order and options are preserved.
- LDAP connections recover after a drop; writes are not repeated blindly.
- Large OU, policy and member lists are paged.
- Disabled accounts opened by link show as disabled; the generated password stays visible until dismissed; bulk selection holds only visible rows.
- The audit page always includes the app's own log, with sign-ins and failures. Sign-ins and sign-outs carry the source address, and the page says when directory changes could not be read.
- Password expiry leaves out disabled and expired accounts.
- A demo session stops working when demo mode is turned off.
- The audit CSV includes the DN of the person who made the change.
- Policy links that could not be read are shown as unknown, not as "Not linked".
- The group list shows "1500+" for a group whose members AD returns in parts.
- Read-only users no longer see the audit log in the navigation.
- Theme preference, contrast, and several dialog and editor defects.

### Changed

- New interface: one page layout everywhere, a dashboard that shows what needs attention, a password reset button on every user row, Undo for enabling and disabling, layouts for tablet and phone, and full keyboard use.
- Dates have one unambiguous format (`22 Dec 2026, 21:55`). Exports use ISO 8601.
- Expired accounts are shown as expired instead of active.
- New users and groups are created in `CN=Users` when the search base is the domain root, not in the root itself.
- Password expiry: enter or generate the new password in the dialog. It can no longer be left blank.
- The Sessions tab, which had no function, is removed. The password policy has its own tab in Settings.
- The setup wizard checks that the domain name matches the directory and that the service account can read it, explains a failed connection, and shows which groups can sign in. The local administrator needs a password of at least 12 characters.
- The password requirements in the dialogs show the minimum length that is really checked.
- `SETUP_TOKEN` must have at least 16 characters in production.
- Group names may contain spaces and up to 64 characters; user names may contain inner spaces.
- The settings page no longer has the General tab or density option. Controls that a role cannot use are hidden or disabled.
- Computers can no longer be added, disabled or deleted from the computers page.
- CSV cells that begin with `=`, `+`, `-`, `@`, tab or carriage return get a leading apostrophe.
- Internal working notes and old audit reports were removed from the repository.

### Known issues

- Locked-out accounts cannot be unlocked in the app, and the lists do not show that an account is locked.
- Group policies cannot be created or deleted, and organizational units are read-only in the web interface.
- When Windows events are read from domain controllers (`ENABLE_WINRM`), missing rights to the Security log look the same as "no events".
- Tested against a Samba 4 domain controller. Try it on a test OU of your Windows Server domain before you rely on it.
