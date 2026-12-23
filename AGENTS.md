# AD Manager: contributor and agent guide

Web console for a single Active Directory domain: Next.js (App Router, `output: 'standalone'`), React 19, TypeScript strict, Tailwind CSS 4, `ldapts`, `jose`, `zod` 4, `better-sqlite3`. Exact versions are in `package.json`. Node.js 22 in Docker.

## Commands

```bash
npm run dev         # http://localhost:3000
npm run typecheck
npm run lint
npm run test:run
npm run build
```

Use npm; `package-lock.json` is the only lock file. CI (`.github/workflows/ci.yml`) runs all of the above, `npm audit`, and starts the Docker image.

## Layout

```
src/
  proxy.ts            request gate: IP allowlist, setup redirect, CSP, security headers, request ID
  instrumentation.ts  boot: see lib/runtime/node-runtime.ts
  app/
    api/              route handlers; _lib/ holds the shared write rules
    dashboard/ login/ setup/   pages
  components/         ui/ primitives, layout/, users/, search/, accessibility/
  hooks/  styles/     shared hooks, design tokens (styles/tokens.css)
  lib/
    config/           app, LDAP and password-policy settings, env validation
    db/               SQLite: passkeys, local admin, audit, revoked tokens, rate limits, app settings
    ldap/             connection pool, queries, escaping, errors, list cache
    services/         business logic
    utils/            rbac, dn-scope, input-validator, csrf, confirmation, rate limiting
  __tests__/          vitest
test/samba-ad/        disposable domain controller for smoke tests
```

The request gate only checks that a session cookie exists. **Every non-public route verifies the session itself**; `src/__tests__/api/route-auth.test.ts` fails for a new route that does not.

## Rules for code that reaches the directory

- Call LDAP through `withLdap(operation, { idempotent })` from `@/lib/ldap`. Mark only reads and truly repeatable operations idempotent: a write is never repeated after it started.
- Escape every value in a filter with `escapeLDAPFilter`. Check DNs with `parseDn`, `isSameDn` and `isDnInUserScope` (`lib/utils/dn-scope.ts`), never with string matching.
- A route that changes an object uses `app/api/_lib/directory-write.ts`: `parseBody` (strict zod schema), `resolveTarget` (real DN, class, scope), `assertMayModify` (Tier-0), `confirmDelete`, `audited` (one audit row for success or failure).
- Tier-0 is decided only by `isTier0Dn` in `lib/services/tier0.service.ts`. It fails closed, with one exception: when the bind account may not read the permissions of the domain root, the other checks decide and the log has one `[TIER0]` warning. The client-side check in `lib/utils/tier0.ts` is a hint for the interface, not a control.
- A route that lets a non-administrator set a `userPrincipalName` calls `assertMayUseUpn` (same file).
- Never report a failed or partial change as success. Return `warnings[]` for group changes that failed beside a saved change.
- Updates carry only changed fields. An empty string clears an attribute (send `replace` with no values). `userAccountControl` and `pwdLastSet` are written only when asked.
- Multi-step values (`userAccountControl`, `gPLink`) use `compareAndSetAttribute`.
- Turn LDAP errors into client messages with `toDirectoryError` and `getSafeErrorMessage`; do not return raw messages.

## Authentication and roles

`auth.service.ts` finds the account with the service connection, checks the password with a separate bind, resolves `ALLOWED_LOGIN_GROUPS`, `ADMIN_GROUPS` and `OPERATOR_GROUPS` to DNs (parsed by `lib/utils/group-setting.ts`), and issues a JWT in the `__Host-ad-manager-session` cookie. Refresh reads the account and groups again. So does `getCurrentUser` for every request that is not a GET, with a limit of 5 seconds; when AD does not answer, the role in the token stays. A POST that only reads passes `checkAccount: false`. A change that is stored outside AD must be refused when an AD session could not be checked (`requireSession` and `directoryUnavailable` in `app/api/auth/webauthn/session.ts`). A password change ends older sessions and passkeys. The local administrator (`local-user.service.ts`) works only when AD cannot answer or does not have the name.

Permissions per role are `RolePermissions` in `lib/config/app.config.ts`; check them with `hasPermission`, `withPermission` or `withAuth` (`lib/utils/rbac.ts`). State-changing handlers use `withCSRFValidation`; limited ones `withRateLimit`, which also sets up the request context for logs.

## Configuration

Read `process.env` when the value is needed, not when the module loads: the setup wizard changes it in the running process. Wizard values are stored as JSON in the data directory (`lib/utils/env-writer.ts`) and loaded at boot; real environment variables win. A new variable goes into the table in `README.md` and, for Docker, into `docker-compose.yml` without a default.

## Interface

- Target: current Chrome and Edge. Popover API, CSS anchor positioning, container queries, subgrid, View Transitions and `content-visibility` are used without fallbacks.
- Server Components by default; `'use client'` where needed. Import with `@/`.
- Follow `docs/DESIGN_SYSTEM.md`. Reuse `components/ui`. Keep keyboard access, labels and visible focus.
- Hide or disable controls the role cannot use; the server still enforces the permission.

## Tests

Vitest, in `src/__tests__`. Mock at the LDAP or service boundary and assert behavior. Use `example.com` or `example.test` names only. A security fix or a false-success fix comes with a regression test.

## Documentation

`docs/api.md` (keep it in step with the routes), `docs/DESIGN_SYSTEM.md`, `docs/release/RELEASE_CRITERIA.md`, `CHANGELOG.md`, `SECURITY.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
