# Changelog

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
