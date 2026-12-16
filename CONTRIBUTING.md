# Contributing to connect-caminte

connect-caminte is an independent repository; no sibling checkout is required.
See [AGENTS.md](https://github.com/biggora/connect-caminte/blob/master/AGENTS.md) for a file map and change recipes.

## Getting started

Working on the repository needs Node.js 20.19 or newer (the package runs on
Node.js 18 or newer) and npm.

```bash
git clone https://github.com/biggora/connect-caminte.git
cd connect-caminte
npm ci
```

The store depends on `caminte@^1.0.0`; `npm ci` installs the version selected
by package-lock.json. Verify it with `npm ls caminte`.

## Before you open a pull request

```bash
npm run lint          # ESLint; it must end without an error
npm test              # features, security, Express compatibility, integration, types
```

`npm test` includes integration tests against Redis and MongoDB, and then
TypeScript checking. By default it connects to `127.0.0.1:6379` and
`127.0.0.1:27017`. Use dedicated test servers, not an existing application
database. Tests can skip when servers are unreachable or authentication
fails; inspect the pending count and stderr.

The suites on their own: `npm run test:features`, `npm run test:security`,
`npm run test:express`, `npm run test:integration`, `npm run check:types`.

`test:express` also runs SQLite lifecycle regressions in isolated child processes
using temporary database files. They hold real table initialization until the
first HTTP request reaches the store, verify migration error callbacks, and
check concurrent/repeated shutdown and native handle release. No external
database server is needed; the development `sqlite3` dependency must be installed.

## Dedicated integration databases

One option is disposable Docker containers, with no mounted volumes:

```bash
docker run --rm -d --name connect-caminte-test-redis -p 127.0.0.1:16379:6379 redis:7-alpine
docker run --rm -d --name connect-caminte-test-mongo -p 127.0.0.1:17017:27017 mongo:7
docker exec connect-caminte-test-redis redis-cli ping
docker exec connect-caminte-test-mongo mongosh --quiet --eval 'db.adminCommand({ping:1}).ok'
```

Wait for both probes to succeed, then run the suite using the mapped ports:

```bash
CC_REDIS_PORT=16379 CC_MONGO_PORT=17017 npm run test:integration
```

In PowerShell:

```powershell
$env:CC_REDIS_PORT = '16379'
$env:CC_MONGO_PORT = '17017'
npm run test:integration
Remove-Item Env:CC_REDIS_PORT, Env:CC_MONGO_PORT
```

Stop only these containers afterwards:
`docker stop connect-caminte-test-redis connect-caminte-test-mongo`.
They are removed automatically by `--rm`. If the example ports are occupied,
choose unused ones and update the environment variables accordingly.

## Published core and local core

The normal source-tree test result uses the locked npm dependency. Its CI
test jobs replace that with a packed core checkout; report that as a separate
compatibility check. The package job instead installs the archive with
ordinary published dependencies.

To reproduce the local-core path, run `npm pack --ignore-scripts` in the core
checkout, then install that archive here:

```bash
npm install --no-save --package-lock=false "/absolute/path/to/caminte-VERSION.tgz"
npm ls caminte
npm test
```

Use the actual archive path. This avoids inheriting a linked checkout's
development dependencies. Run `npm ci` to restore the locked dependency.

## Baseline and archive contents

Record `git rev-parse HEAD`, `node --version`, `npm --version` and
`npm ls caminte` inside this repository, along with integration ports,
warnings and skips. The
[December 2026 baseline](https://github.com/biggora/connect-caminte/blob/master/docs/maintenance/baseline-2026-12-16.md) separates
the ordinary run from a run against dedicated databases.

`npm pack --dry-run --json --ignore-scripts` lists publishable files.
The package includes its consumer guides under `docs/`, this contribution
guide and LICENSE (the same MIT text as README.md). Historical reports,
agent instructions, test tooling and examples remain repository-only.

From a source checkout, run `node scripts/check-package.js`. It installs the
archive into a new temporary project with normal npm dependencies, checks
documentation and links, then verifies HTTP session persistence and logout
using memory and SQLite with Express 4 and 5. SQLite is installed explicitly in
the consumer. For each Express version, separate child processes create a
session, restart with the same cookie/database and update it, then restart again
to verify the update and logout. Another process shuts down immediately after
construction. Every SQLite child uses public shutdown/close calls, checks all
four concurrent/repeated callbacks, and renames/restores its database file.
The parent waits for each process to exit before starting the next one.
The HTTP checks reject native errors on stderr even when the child exits with
status zero. The script also compiles a TypeScript
consumer against the installed declarations. No Redis or MongoDB server is
needed; network access is required for npm dependencies. CI and publishing
run this check without replacing the core. Successful temporary projects
are removed; failures retain the project and print its path. For a nonstandard
npm layout, use `npm exec -- node scripts/check-package.js`.

## Code

- Write for Node.js 18, in CommonJS, the way the surrounding code is
  written.
- A session id is checked (`isValidSessionId`) before anything is read from
  or written to the database, and the data of a session goes through
  `sanitizeSessionData` before it is stored: only the session's own
  properties are kept, and `__proto__`, `constructor` and `prototype` are
  dropped. Keep both in place, and keep the tests of
  `test/security/session-store.test.js` green.
- A change in how a session is stored or read belongs in
  `test/features.test.js` and, for Redis and MongoDB, in
  `test/integration/redis-mongo.test.js`.

## Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):
`type(scope): subject`.

## Reporting issues

Name the Node.js version, the connect-caminte and caminte versions, the
driver and the version of its driver, and the express-session version.

## License

The package declares the [MIT license](./LICENSE). By contributing, you agree
that your contributions will be licensed under it as well.
