# Security policy

AD Manager holds a service account that can write to Active Directory. Treat the
host that runs it as a Tier-0 asset.

## Reporting a vulnerability

Do not open a public issue. Use **Security → Report a vulnerability** in this
repository. Include the version, the steps to reproduce, and the impact.

## Supported versions

Only the latest release receives security fixes.

## Deployment requirements

- Serve the app over HTTPS behind a reverse proxy. The session cookie uses the
  `__Host-` prefix, so sign-in does not work over plain HTTP except on `localhost`.
- Do not expose the container port to users directly. Client addresses are read
  from `X-Forwarded-For`, which only a trusted proxy may set. Set
  `TRUSTED_PROXY_HOPS` to the real number of proxies.
- Use `ldaps://` with certificate verification (`LDAP_REJECT_UNAUTHORIZED=true`).
- Give the service account only the delegated rights it needs. Do not use a
  member of Domain Admins.
- Give the service account an explicit `userPrincipalName`, or enter its full
  distinguished name in `LDAP_BIND_DN`. Otherwise another account that gets the
  same name can keep the app from signing in to the directory.
- Name the groups in `ADMIN_GROUPS`, `OPERATOR_GROUPS` and `ALLOWED_LOGIN_GROUPS`
  by SID or full distinguished name. A plain name stops working when a second
  group in the domain gets it.
- Restrict access with `IP_ALLOWLIST` to administrator networks.
- Back up the `/app/data` volume and protect the backups. It holds the saved
  configuration with the bind password and session key in plain text, passkeys,
  the local break-glass account, revoked sessions and the audit log.
- Know the limits of sessions and of the Tier-0 protection. See the next sections.

## Limits of sessions and passkeys

Every changing request reads the AD account again: its state, its groups, its
role, and when its password was set. A disabled account, a lost sign-in group or
a password change ends the session there and at the next session refresh.

- Requests that only read are not checked again. They work until the session
  expires (`SESSION_MAX_AGE`, 1 hour by default).
- When AD does not answer within 5 seconds, a changing request continues with the
  role from the sign-in. If the directory is down, its own changes fail too; if it
  is only slow, they can succeed. The password policy of the app and new passkeys,
  which are not stored in AD, are refused.
- The service account must be allowed to read `pwdLastSet`, as it is by default.
  If it is not, passkeys do not work, and a password change does not end sessions.
  The same applies to an account whose password never expires while AD marks it as
  "must change password at next logon", until its password is set again.
- A password change ends the use of all passkeys registered before it.

## Limits of the Tier-0 protection

Operators cannot change privileged objects. The app finds them by group
membership, protected-account and delegation flags, and the permissions of the
domain root. The last part covers, for example, the directory synchronization
account of Microsoft Entra Connect (`MSOL_...`) and Exchange groups that may
change permissions of the domain.

- The service account must be allowed to read the permissions of the domain root,
  as every account is by default. If it is not, the app logs one `[TIER0]`
  warning and uses only the other checks. In every other case of doubt an object
  counts as privileged.
- Rights of groups that hold everyone, such as Domain Users, Users or
  Authenticated Users, are not counted. Remove such rights.
- The app does not see rights on other objects: `AdminSDHolder`, the Domain
  Controllers OU and other OUs, group policies, and single accounts. On the
  domain root it does not count the right to link group policies, or rights that
  apply only to one class of objects below it, such as all users.
- It does not know which servers are critical, except domain controllers,
  certificate authorities in `Cert Publishers`, and servers trusted for
  delegation. AD FS and synchronization servers are treated as ordinary computers.

Keep accounts and servers of these kinds out of reach of the service account, or
let the app protect them: put them in a security group of their own and add that
group to `ADMIN_GROUPS`. Operators can then no longer change them. Follow all of
these rules, because the same setting gives the admin role:

- `ADMIN_GROUPS` replaces the default. List your administrator groups in it too
  (by default `Domain Admins` and `Enterprise Admins`), with `;` between the
  entries.
- Do not list the new group in `ALLOWED_LOGIN_GROUPS`. Membership then does not
  allow anyone to sign in.
- Never add a person who may sign in. That person would become an administrator
  of the app.
