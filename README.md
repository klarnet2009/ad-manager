# AD Manager

A web console for day-to-day Active Directory administration: users, groups, computers, organizational units and Group Policy links, without ADUC or PowerShell. It is built for IT staff. It is not a self-service portal.

![A locked account opened beside the user list](docs/images/users.png)

The app holds a service account that can write to your directory. Treat the host that runs it as a Tier-0 asset. See [SECURITY.md](SECURITY.md).

## Features

- Help desk: see why an account cannot sign in (locked, disabled, expired), unlock it, reset the password in the same step
- Users: create in the right OU, edit, set an end date, enable, disable, move, delete, copy group membership, expiring passwords
- Groups: create, edit, delete, manage members
- Computers: find by type, operating system and OU, edit, enable, disable, move, delete, also several at once
- Organizational units: browse the tree with managers, linked policies and contents; create, rename, move and delete OUs. Org chart from the manager of each user
- Group Policy: view, edit description and status, manage links. Creating and deleting a policy stays in the Group Policy Management Console
- Global search, bulk operations, CSV export
- Audit log of the changes made through the app, with the old and the new value, kept for 90 days unless you [change it](#password-policy-features-logging)
- Passkey sign-in (WebAuthn) and a local break-glass administrator
- Roles (admin, operator, read-only) taken from AD group membership

Upgrading from an earlier version? Read [CHANGELOG.md](CHANGELOG.md) first: 2.0.0 has breaking configuration changes.

## Requirements

- Docker with Compose, or Node.js 22 and npm
- A domain controller reachable over LDAPS (port 636), with names that resolve from the app host
- A service account with delegated rights on the objects it manages. Do not use a member of Domain Admins
- **HTTPS in front of the app**, for every address except `localhost`

## HTTPS is required

The session cookie has the `__Host-` prefix and the `Secure` flag, and the app sends `upgrade-insecure-requests` and HSTS (with `includeSubDomains`). Over plain HTTP on any host other than `localhost`, sign-in returns to the login page and pages do not load correctly.

Run a TLS reverse proxy in front of the app. With Caddy on the same host and your own certificate:

```
ad.example.com {
    tls /etc/caddy/ad.example.com.crt /etc/caddy/ad.example.com.key
    reverse_proxy 127.0.0.1:3100
}
```

Then set `TRUSTED_PROXY_HOPS=1` (the number of proxies in front of the app). Without it `X-Forwarded-For` is ignored: all users share one sign-in limit, and the audit log and `IP_ALLOWLIST` see only the proxy address. A proxy other than Caddy must pass `Host` and append to `X-Forwarded-For`.

The container port is published on `127.0.0.1` only. For a proxy on another host, set `AD_MANAGER_BIND` to an address of this host that only the proxy can reach.

## Install with Docker

1. Create a `.env` file next to `docker-compose.yml`:

   ```
   TRUSTED_PROXY_HOPS=1
   ```

2. Start the container and the proxy.

   ```bash
   docker compose up -d --build
   ```

3. Read the one-time setup token from the log:

   ```bash
   docker compose logs ad-manager
   # [SETUP] AD Manager is not configured. Open /setup and enter this setup token: ...
   ```

4. Open the app at its final HTTPS address, for example `https://ad.example.com`. The wizard saves the address you use as `NEXTAUTH_URL`, and passkeys are bound to it.
5. In the wizard, enter the full DNS name of the domain, the domain controller by the host name in its certificate, and the service account. Keep **Verify the server certificate** on and test the connection: the wizard says what is wrong. Then create the local break-glass administrator (at least 12 characters).
6. Sign in with an AD account from an allowed group (by default Domain Admins or Enterprise Admins). To let operators in, set `ALLOWED_LOGIN_GROUPS` and `OPERATOR_GROUPS`, by SID or full DN.

The image runs as a non-root user. `GET /api/health` is the health check.

### Private or self-signed AD certificate

Mount the CA certificate and point Node.js at it, for example in `docker-compose.override.yml`:

```yaml
services:
  ad-manager:
    volumes:
      - ./ad-ca.pem:/app/ad-ca.pem:ro
    environment:
      - NODE_EXTRA_CA_CERTS=/app/ad-ca.pem
```

`NODE_EXTRA_CA_CERTS` must be a real process or container variable. Node.js reads it before the app loads any saved configuration or `.env.local`. The same override file is the place for `extra_hosts` if DNS cannot resolve the domain controller.

## Install without Docker

```bash
npm ci
npm run build
TRUSTED_PROXY_HOPS=1 npm start -- -H 127.0.0.1    # port 3000; change with PORT
```

Next.js warns that `next start` does not work with the `standalone` output. The app works this way; the setting is for the Docker image. In PowerShell, set variables first: `$env:TRUSTED_PROXY_HOPS = 1`.

`-H 127.0.0.1` keeps the port away from the network, so that only the proxy can reach it. Point the proxy at port 3000, then follow steps 3 to 6 above (the token is in the console output). Set `NODE_EXTRA_CA_CERTS` in the shell or service unit if your CA is private.

For development: `npm install && npm run dev`, then open `http://localhost:3000`. No setup token is needed outside production.

## Configuration

The wizard writes `ad-manager.config.json` in the data directory (`/app/data` in Docker). You can also set everything with environment variables, or in a `.env.local` file without Docker (the tables below list every variable). A variable set in the environment wins over the saved file.

The saved file contains the **bind password and the session signing key** in plain text, next to the database with passkeys, the local administrator, revoked sessions and the audit log. Restrict access to the data directory and protect its backups. On Windows, set the folder permissions yourself.

In Docker, `docker compose restart` does not apply changes to `.env` or the compose files: run `docker compose up -d` after changing a variable.

To run the wizard again, set `SETUP_TOKEN`, restart (Docker: `docker compose up -d`), and open `/setup?reconfigure=1`. Values that come from the environment cannot be changed there. Restart afterwards.

Docker passes through only the variables listed in `docker-compose.yml`. Add others in an override file.

### LDAP

| Variable | Default | Purpose |
|---|---|---|
| `LDAP_URL` | none | `ldaps://dc01.example.com:636`. Unset: the app opens the setup wizard. Production refuses `ldap://` |
| `LDAP_BASE_DN` | none | Domain base, `DC=example,DC=com`. Required with `LDAP_URL` |
| `LDAP_SEARCH_BASE` | none | Search root. Required with `LDAP_URL` |
| `LDAP_BIND_DN` | none | Service account, full DN (preferred) or UPN. Required with `LDAP_URL` |
| `LDAP_BIND_PASSWORD` | none | Its password. Required with `LDAP_URL` |
| `LDAP_USERS_BASE`, `LDAP_GROUPS_BASE`, `LDAP_COMPUTERS_BASE` | `LDAP_SEARCH_BASE` | Narrower search roots. New groups, and new users without a chosen OU, are created here, or in `CN=Users` when the base is the domain root |
| `LDAP_GPOS_BASE` | `CN=Policies,CN=System,<search base>` | Where policy objects are |
| `LDAP_REJECT_UNAUTHORIZED` | verify | `false` turns off certificate verification |
| `LDAP_REQUIRE_VALID_CERT` | off | `true` makes the app refuse to start with verification off |
| `NODE_EXTRA_CA_CERTS` | none | CA file for a private certificate (read by Node.js) |
| `LDAP_CONNECT_TIMEOUT` | `5000` | Milliseconds |
| `LDAP_OP_TIMEOUT` | `10000` | Milliseconds |
| `LDAP_TOTAL_DEADLINE_MS` | `15000` | Limit for one operation including retries. The account check before a change has its own limit of 5 seconds |
| `LDAP_MAX_RETRIES` | `3` | Attempts for a read |
| `LDAP_POOL_SIZE` | `3` | Connections in the pool, 1 to 8 |
| `LDAP_HEALTH_CHECK_IDLE` | `10000` | Check a connection idle this long, ms |
| `LDAP_KEEPALIVE_INTERVAL_MS` | `90000` | Keep-alive interval, ms |
| `LDAP_LIST_CACHE_TTL_MS` | `30000` | How long directory lists are cached, ms; `0` turns it off |

### Sign-in and application

| Variable | Default | Purpose |
|---|---|---|
| `ALLOWED_LOGIN_GROUPS` | `Domain Admins,Enterprise Admins` | Who may sign in. List the operator and read-only groups here too: the default admits administrators only |
| `ADMIN_GROUPS` | `Domain Admins,Enterprise Admins` | Admin role |
| `OPERATOR_GROUPS` | `Help Desk,Support Staff` | Operator role, for members who may also sign in. Others who may sign in are read-only |
| `NEXTAUTH_SECRET` | generated and saved | Session signing key, at least 32 characters |
| `NEXTAUTH_URL` | from the wizard | Public HTTPS address; used for passkeys |
| `ALLOWED_HOSTS` | none | Extra host names accepted for passkeys, comma-separated |
| `CSRF_SECRET` | `NEXTAUTH_SECRET` | Separate key for CSRF tokens |
| `SESSION_MAX_AGE` | `3600000` | Session length in ms, a whole number from `60000`; the app does not start with another value. A session can be extended for at most 8 hours. A disabled account or a changed password ends it at the next change; reading stays possible until it expires |
| `SETUP_TOKEN` | none | Setup token you choose, at least 16 characters; also allows the wizard to run again. Remove it afterwards |
| `DATA_DIR` | `./data` | Data directory. Not passed through by Compose, so data stays on the volume |

Only **direct** members of these groups count for sign-in and roles. Nested membership and the primary group do not. Group settings take SIDs, full DNs or names. Separate full DNs with `;`. Prefer SIDs or full DNs: a name that matches no group or several groups is ignored, so a second group with the same name turns the setting off. The server log warns at start about each group set by a plain name. `Domain Admins` and `Enterprise Admins` are always matched by SID.

### Network

| Variable | Default | Purpose |
|---|---|---|
| `TRUSTED_PROXY_HOPS` | `0` | Reverse proxies in front of the app, 1 to 10 |
| `IP_ALLOWLIST` | open | Comma-separated IPs and CIDR ranges, such as `192.168.10.0/24`. A malformed entry matches nothing and is named in the log at start. Only `/api/health` and the CSP report are exempt |
| `AD_MANAGER_BIND` | `127.0.0.1` | Compose only: host address for port 3100 |
| `PORT`, `HOSTNAME` | `3100`, `0.0.0.0` in the image | Listen port and address (read by Next.js) |

### Password policy, features, logging

| Variable | Default | Purpose |
|---|---|---|
| `PASSWORD_MIN_LENGTH`, `PASSWORD_MAX_LENGTH` | `12`, `256` | For passwords set in the app. A value saved on the settings page wins |
| `PASSWORD_REQUIRE_UPPERCASE`, `_LOWERCASE`, `_NUMBERS`, `_SPECIAL` | `true` | Complexity rules (`PASSWORD_REQUIRE_...`) |
| `ENABLE_BULK_OPERATIONS` | `true` | `false` refuses operations on two or more items |
| `ENABLE_WINRM` | `false` | Read Security events from domain controllers. Needs PowerShell on the app host, so not the Docker image |
| `DC_NAMES` | none | Comma-separated domain controllers for WinRM |
| `WINRM_TIMEOUT_MS` | `30000` | WinRM timeout |
| `AUDIT_LOG_RETENTION_DAYS` | `90` | Days that the audit log is kept; older rows are deleted once a day. A whole number, 1 or more: for a long time use a large number, such as `3650`. Production refuses to start with anything else, also with `0` |
| `DIAGNOSTICS_RETENTION_DAYS` | `14` | The same for the slow-operation log |
| `LDAP_DEBUG` | off | `1` logs connection details |
| `SLOW_REQUEST_MS` | `3000` | API requests that take this long are tagged `[SLOW]` in the log. Every API request has one log line with status, duration, request ID and person |
| `LDAP_SLOW_MS` | `3000` | LDAP calls this slow are recorded |

### Development only

| Variable | Purpose |
|---|---|
| `ENABLE_DEMO_MODE`, `DEMO_USERNAME`, `DEMO_PASSWORD` | Sign in without a directory. Production refuses to start with demo mode |
| `NODE_TLS_REJECT_UNAUTHORIZED` | Production refuses `0` |
| `NODE_ENV`, `NEXT_RUNTIME`, `npm_package_version` | Set by Node.js, Next.js and npm |
| `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_VERSION`, `NEXT_PUBLIC_BUILD_DATE` | Shown on the settings page |

## Backup, update and restore

Everything the app keeps is in the data directory: `ad_manager.db` (audit log, passkeys, local administrator, revoked sessions, settings) and `ad-manager.config.json`. Stop the app before you copy it, so that the copy is complete:

```bash
docker compose stop
docker run --rm -v ad-manager_ad-manager-data:/data -v "$PWD":/backup alpine tar czf /backup/ad-manager-data.tgz -C /data .
docker compose start
```

`docker volume ls` shows the name of the volume; it begins with the name of your project folder. The copy holds the bind password, so protect it like the server itself.

A new version updates the database when it starts. Before that it writes a copy beside it, `ad_manager.before-schema-<version>.<time>.db`; delete old copies yourself. A version refuses to start with a database from a newer one. To go back, stop the app, put the copy in the place of `ad_manager.db` (the name below is an example), remove `ad_manager.db-wal` and `ad_manager.db-shm`, and start the previous version:

```bash
docker compose stop
docker run --rm -v ad-manager_ad-manager-data:/data alpine sh -c \
  'cd /data && cp ad_manager.before-schema-2.20261223120000-1.db ad_manager.db && rm -f ad_manager.db-wal ad_manager.db-shm && chown 1001:1001 ad_manager.db'
```

Events that were recorded after the update are not in that copy.

## Development

```bash
npm run dev         # development server
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm run test:run    # vitest, single run
npm run build       # production build
```

[`test/samba-ad/`](test/samba-ad/README.md) builds a disposable Samba domain controller (`example.test`) for smoke tests. Never use it in production.

Documentation: [API reference](docs/api.md), [design system](docs/DESIGN_SYSTEM.md), [release criteria](docs/release/RELEASE_CRITERIA.md), and [AGENTS.md](AGENTS.md) for the code layout and conventions.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
