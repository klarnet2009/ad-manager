# Release readiness criteria

A release is **ready** only when every gate marked *Blocker* passes with recorded
evidence. A gate that was not checked counts as failed. *Required* gates may be
waived, but only in writing, in the release notes.

## A. Security

| # | Gate | Level | How it is checked |
|---|------|-------|-------------------|
| A1 | No critical or high vulnerability in production dependencies | Blocker | `npm audit --omit=dev --audit-level=high` exits 0 |
| A2 | Every API route enforces a verified session and a permission, or is on the documented public list | Blocker | Route by method matrix, enforced by a test |
| A3 | Every state-changing route validates CSRF, or its exemption is documented | Blocker | Same matrix and test |
| A4 | Every request body, path and query input is validated on the server | Blocker | Code review, negative tests |
| A5 | LDAP filters and DNs are always escaped | Blocker | Code review, injection tests |
| A6 | An operator cannot reach Tier-0 (privileged accounts, groups, GPOs), directly or through nesting | Blocker | RBAC tests |
| A7 | The setup wizard cannot be used to take over an installed instance | Blocker | Tests for each configuration state |
| A8 | Client IP, IP allowlist and rate limits cannot be bypassed with forged headers | Blocker | Tests with forged `X-Forwarded-For` |
| A9 | The app refuses to start in production with a weak secret or demo mode | Blocker | Boot test |
| A10 | Errors and logs do not expose secrets, DNs or stack traces to clients | Required | Code review |

## B. Correctness

| # | Gate | Level | How it is checked |
|---|------|-------|-------------------|
| B1 | Type check passes with 0 errors | Blocker | `tsc --noEmit` |
| B2 | Lint passes with 0 errors | Blocker | `npm run lint` |
| B3 | All tests pass, none skipped without a reason | Blocker | `npm run test:run` |
| B4 | Each security fix has a regression test | Blocker | Review of the diff |
| B5 | No known bug that loses data or reports success falsely | Blocker | Code review |
| B6 | Directory writes work against a real domain controller: user, group, membership, move, bulk, password | Blocker | Smoke test on a test domain |

## C. Architecture and operations

| # | Gate | Level | How it is checked |
|---|------|-------|-------------------|
| C1 | Production build succeeds | Blocker | `npm run build` |
| C2 | The Docker image builds, starts, and reports healthy | Blocker | `docker build`, `/api/health` |
| C3 | Sessions, passkeys, audit log and configuration survive a container rebuild | Blocker | Restart test |
| C4 | LDAP operations have a total deadline and writes are not retried blindly | Required | Code review, tests |
| C5 | No unused modules or dependencies | Required | Code review |

## D. Interface

| # | Gate | Level | How it is checked |
|---|------|-------|-------------------|
| D1 | Every page renders without console errors in light and dark themes | Blocker | Browser run |
| D2 | Every page has loading, empty and error states | Required | Browser run, code review |
| D3 | Text and controls meet WCAG 2.2 AA contrast, and all actions work from the keyboard | Required | Measurement, browser run |
| D4 | Layout holds at 375, 768 and 1440 px | Required | Browser run |

## E. Repository

| # | Gate | Level | How it is checked |
|---|------|-------|-------------------|
| E1 | No secrets, personal data or internal hostnames in tracked files | Blocker | Scan |
| E2 | No secrets or personal data in the git history (public release only) | Blocker | History scan |
| E3 | README lets a new administrator install and run the product | Blocker | Followed step by step |
| E4 | LICENSE, SECURITY.md and CHANGELOG.md are present and current, and private vulnerability reporting is enabled | Required | Review |
| E5 | CI runs type check, lint, tests, build and dependency audit | Required | Workflow file, green run |
| E6 | One version number across `package.json`, the app and the tag | Required | Review |
