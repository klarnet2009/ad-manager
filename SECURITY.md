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
- Keep accounts with directly granted directory rights out of reach of the
  service account, for example the directory synchronization account of Microsoft
  Entra Connect (`MSOL_...`). The Tier-0 protection recognizes privileged groups
  and protected accounts, not rights granted by an ACL, so an operator could
  reset the password of such an account.
- Restrict access with `IP_ALLOWLIST` to administrator networks.
- Back up the `/app/data` volume and protect the backups. It holds the saved
  configuration with the bind password and session key in plain text, passkeys,
  the local break-glass account, revoked sessions and the audit log.
