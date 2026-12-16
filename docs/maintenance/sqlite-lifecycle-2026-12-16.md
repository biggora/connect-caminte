# SQLite lifecycle fix — 2026-12-16

Base commit: `b5300ed`. This follow-up resolves the two SQLite blockers in
[the onboarding evaluation](./agent-onboarding-2026-12-16.md). The dated
evaluation remains a record of the original failures.

## Behavior

SQLite store operations wait for the existing autoupdate callback to complete
table and index creation. Failed initialization is logged once and returned to
waiting and later operation callbacks; healthCheck keeps its existing
`(null, false, info)` error-reporting shape. Invalid session IDs still fail
synchronously. Periodic cleanup skips an uninitialized SQLite store.

SQLite shutdown clears timers, waits for initialization to settle, and closes
the native handle once using its callback. Concurrent and repeated shutdown or
close calls share the result. It bypasses the core SQLite disconnect method,
which closes the same handle without waiting for native close completion.
Other adapters retain their existing initialization and shutdown paths.

The constructor callback remains synchronous with the session model. No public
method signatures, options, npm commands, dependencies or lockfile changed.
The TypeScript constructor comment now describes its existing callback timing.
Applications should finish active requests before shutting down their store.

## Regression coverage

`test/express-compat.test.js` runs `test/fixtures/sqlite-lifecycle.cjs` in child
processes and requires both exit status zero and empty stderr:

- Express 4 and 5: hold actual SQLite DDL until the first HTTP request enters
  set, release it, then verify the saved cookie increments state from 1 to 2.
  The constructor callback must remain synchronous. Only connection opening is
  awaited to control the test; no consumer polling for tables is used.
- Shutdown immediately after construction: concurrent shutdown/close/shutdown,
  then repeated close, must close the handle once, call all four callbacks,
  await native close, clear timers, reject subsequent native SQL, and allow
  renaming the database file. Native error events must remain empty.
- Failed DDL: pending and later operations receive the original error without
  issuing model queries; healthCheck and invalid-ID behavior stay compatible;
  shutdown still releases the handle.

Before the implementation, the three first-request/shutdown cases failed:
`SQLITE_ERROR: no such table: session`, and six native close attempts for three
shutdown calls. The original run is retained outside this repository.

`scripts/check-package.js` additionally installs sqlite3 explicitly into its
clean archive consumer. With Express 4 and 5, it tests immediate requests,
cookie persistence after server/store recreation on the same file, logout,
shutdown and repeated close. The child must exit naturally without stderr.
Memory and TypeScript consumer checks remain included.

## Verification

All runs below used Windows, sqlite3 6.0.1 and npm 10.8.2:

| Environment | Check | Result |
|-------------|-------|--------|
| Original checkout, Node 20.19.4, linked sibling core 1.0.1 | npm test, dedicated Redis/MongoDB | 107 passing, zero pending; types passed |
| Independent clone + npm ci, Node 20.19.4, locked npm core 1.0.0 | npm test, dedicated Redis/MongoDB | 107 passing, zero pending; types passed |
| Same independent clone, Node 22.23.1 / 24.21.0 | Features, security, Express/SQLite, types | 90 passing on each; types passed |
| Archive consumer, Node 20.19.4 / 22.23.1 / 24.21.0, published npm core 1.0.1 | node scripts/check-package.js | All three passed |
| Original checkout | npm run lint -- scripts/check-package.js | Zero errors, five existing unused-catch warnings |

Dedicated Redis/MongoDB containers used ports 63420/63422, with no volumes,
and were stopped afterwards. Existing application services were untouched.
The independent checkout has a real installed core, without a sibling link.
The lockfile's tar 8.1.8 dependency reports a pre-existing Node >=22 engine
warning during npm ci on Node 20; archive sqlite3 installation reports the
prebuild-install deprecation warning. Neither warning came from the HTTP
regression children, whose stderr must be empty.

Linux CI was not executed locally. Persistence was tested across actual
server/store recreation within a child process, not a separate OS-process
restart. Machine-specific logs and the independent-checkout path are in the
enclosing workspace at `reports/2026-12-16-store-sqlite/`.
