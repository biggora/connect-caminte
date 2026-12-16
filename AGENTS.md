# connect-caminte

An `express-session` store backed by CaminteJS. The public factory takes
the `express-session` module and returns the store class; it supports
Express 4 and 5. This repository is independent of the core ORM repository.

## Start here

- [README.md](./README.md): installation, options, session API and shutdown.
- [CONTRIBUTING.md](./CONTRIBUTING.md): environment and database tests.
- [docs/SECURITY.md](./docs/SECURITY.md): secrets, encryption and lifecycle.
- [docs/EXPRESS5-COMPAT.md](./docs/EXPRESS5-COMPAT.md): Express integration.
- [Ecosystem guide](https://github.com/biggora/caminte/blob/master/docs/ecosystem.md).

## File map

| Task | Files |
|------|-------|
| Public entry point | `index.js` |
| Store factory, validation, serialization, expiry and lifecycle | `lib/connect-caminte.js` |
| Persistent session model | `lib/session.js` |
| Public TypeScript API | `types/index.d.ts`, `test/types-smoke.ts` |
| Store behavior and security | `test/features.test.js`, `test/security/session-store.test.js` |
| Express integration and SQLite first-request/shutdown regressions | `test/express-compat.test.js`, `test/fixtures/sqlite-lifecycle.cjs` |
| Real Redis/MongoDB behavior | `test/integration/redis-mongo.test.js` |
| Archive installation, consumer types and cross-process SQLite sessions | `scripts/check-package.js`, `scripts/package-sessions.cjs` |

## Commands

Use the Node version in `.nvmrc`, inside this repository:

```bash
npm ci
npm run lint
npm test
```

`npm test` includes TypeScript checking and Redis/MongoDB integration tests.
Integration tests can skip when servers are unavailable or authentication
fails. Use dedicated servers and `CC_REDIS_PORT` / `CC_MONGO_PORT`; inspect
the pending count. `npm run test:integration` runs that suite separately.

## Change recipes and constraints

- Keep CommonJS and the surrounding style.
- Preserve session ID validation and session-data sanitization; add relevant
  cases in `test/security/session-store.test.js` when changing them.
- Persistence, expiry and lifecycle changes need feature tests and the
  affected Redis/MongoDB integration cases.
- For public option or method changes, update README.md,
  `types/index.d.ts`, `test/types-smoke.ts` and relevant guides.
- `cookie.maxAge` and store `maxAge` are milliseconds; `clear_interval`
  is seconds. Memory sessions do not survive restart or span processes.
- `cleanup()` releases timers; `shutdown()` / `close()` also closes database
  resources. Tests must release stores and HTTP servers.
- SQLite queries wait for autoupdate internally. Keep the constructor callback
  synchronous with the session model, and close the native SQLite handle once
  while awaiting its callback. The Express suite must expose native stderr errors.
- Default installation resolves the core from npm and the lockfile.
  The source-tree CI tests install a packed core checkout instead; the
  separate package job tests the installed store with the published core.
  Report which core was actually tested.
- Keep driver dependencies optional for consumers; install the selected
  driver's package in the consuming application.

Historical results are in [the baseline](./docs/maintenance/baseline-2026-12-16.md).
SQLite lifecycle regressions and validation are recorded in
[the SQLite follow-up](./docs/maintenance/sqlite-lifecycle-2026-12-16.md).
The subsequent archive-consumer check with separate process restarts is in
[the independent SQLite recheck](./docs/maintenance/sqlite-independent-recheck-2026-12-16.md).
Windows/Linux automation results are in
[the archive-process follow-up](./docs/maintenance/archive-process-checks-2026-12-16.md).
Candidate release verification is recorded in
[the release preparation](./docs/maintenance/release-preparation-2026-12-16.md).
