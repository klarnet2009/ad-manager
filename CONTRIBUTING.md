# Contributing

Bug reports and pull requests are welcome.

## Security problems

Do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## Bug reports

Use the bug report form. Before you paste a log or a screenshot, remove domain
names, user names, addresses, passwords and tokens of your organization.

## Pull requests

1. Open an issue first for a new feature or a large change.
2. Read [AGENTS.md](AGENTS.md) for the code layout and conventions, and
   [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) before you change the interface.
3. Add a test that fails without your fix.
4. Run the checks that CI runs:

   ```bash
   npm ci
   npm run typecheck
   npm run lint
   npm run test:run
   npm run build
   ```

5. Add a line to [CHANGELOG.md](CHANGELOG.md) when users will notice the change.

A new API route needs a session check, a permission check, a CSRF check when it
changes data, and a schema for its input. `route-auth.test.ts` and
`route-csrf.test.ts` fail when the session or CSRF check is missing.

## Test directory

Never develop against a production domain.
[test/samba-ad](test/samba-ad/README.md) has a disposable domain controller and
a smoke test that runs the main operations against it.

By contributing you agree that your work is licensed under the
[MIT license](LICENSE).
