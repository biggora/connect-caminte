# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.1] - 2026-12-16

### Fixed

- Migration instructions use ordinary published core dependencies; document
  the constructor callback's existing synchronous session-model contract.
- SQLite session operations wait for table/index initialization, including the
  first request after mounting middleware; migration errors reach callers.
- SQLite shutdown waits for initialization and native close completion, and
  concurrent/repeated `shutdown()` or `close()` calls close the handle once.

### Added

- Bundle LICENSE and consumer guides in npm archives, with repository agent
  instructions and clean archive installation/TypeScript checks.
- Archive-consumer checks restart SQLite sessions in separate processes for
  Express 4 and 5, verify logout and immediate/repeated public shutdown, and
  reject child timeouts, signals and stderr.

## [1.0.0] - 2026-12-15

Major modernized release (previous release on npm was `0.0.4` from 2015-12-30); everything below comes after it.

Depends on `caminte@^1.0.0` and supports Node.js 18+ and Express 4 / Express 5.

### Added

- A session store written as an ES6 class (it used prototype inheritance)
- `touch()` for extending the life of a session
- `cleanup()` and `shutdown()` for releasing the timers and the connection
- `stats()` (counts and memory) and `healthCheck()`
- `on()` and `off()` for the events of a session's life: create, update,
  destroy, touch, error, warning
- Encryption of the stored session data (AES-256-GCM) with `encrypt` and
  `encryptionSecret`
- A serializer of one's own (`serializer`)
- Native expiry for MongoDB (a TTL index on `expires`) and for Redis
- Connection pooling for the adapters that honour it (`pooling`, `poolSize`)
- Validation of session ids (16 to 128 characters; letters, digits, `-`
  and `_`)
- Filtering of the session data before it is stored: only the session's own
  properties are kept, `__proto__`, `constructor` and `prototype` are
  dropped, a string is cut at 10,000 characters and loses its script tags
- Detection of a Passport.js session, and a sanitized user name
- TypeScript definitions (`types/index.d.ts`)
- Compatibility with Express 5, documented in `docs/EXPRESS5-COMPAT.md`
- The README lists the methods, the events and what the store keeps in a
  record. The guides were checked against the code: `docs/MIGRATION.md`
  was written as a migration from 0.0.3 to 0.0.4, which is the release
  on npm and has none of this, and it is the migration from that release
  to this version now; `docs/EXPRESS5-COMPAT.md` had the factory accept
  the Express module for Express 3 and refuse it a page later, and a
  `CAMINTE_DRIVER` the tests do not read; `docs/SECURITY.md` says which
  drivers honour the pool options and which Redis sets an expiry on. The
  tracking beacons of two services that are gone were removed.
- An integration suite against Redis and MongoDB
  (`test/integration/redis-mongo.test.js`): it connects to
  `127.0.0.1:6379` and `127.0.0.1:27017` unless `CC_REDIS_PORT` and
  `CC_MONGO_PORT` say otherwise, and skips when the servers are not there

### Fixed

- The timer of the periodic cleanup kept the process alive and was never
  cleared
- A failure of the constructor was not reported

### Changed

- Node.js 18 or newer (`engines.node` is `>=18.0.0`). Working on the
  repository needs Node.js 20.19 or newer.
- `npm run lint` (ESLint 10 with a flat config); `npm test` runs the
  feature, the security, the Express compatibility and the integration
  suites, then the type check
- The types are checked with TypeScript 7 (`--module nodenext`): TypeScript
  7 removed `--moduleResolution node`
- Dependabot leaves the majors of `nano` and `express` alone: the core is
  verified with nano 10, and `express` is the Express 4 of the compatibility
  suite (Express 5 is installed as the alias `express5`)
- `overrides` in `package.json` install glob 15 and minimatch 11 for mocha
  and nyc, which ask for the versions that have advisories of December 2026
- `overrides` in `package.json` also install tar 8 and node-gyp 13 for
  sqlite3, which asks for tar 7 and node-gyp 12: tar 7 has the advisories
  of December 2026 and no 7.x is patched, and node-gyp 12 cannot extract
  the headers with tar 8. Both need Node.js 22. On Node.js 20 npm warns
  about tar and installs no node-gyp, so a build uses the node-gyp of npm.
  `make test-sqlite` passes on Node.js 20, 22 and 24 with the prebuilt
  binary of sqlite3. sqlite3 6.0.1 extracts its sources with the
  synchronous interface of tar 7: with tar 8 its `VERSION` file stays, the
  one that conflicts with the C++20 `<version>` header on Windows and
  macOS, so a build of sqlite3 from source is affected there. The same
  overrides are in the `caminte` repository.
- Updated dependency on `caminte` to `^1.0.0`.
- Workflows on GitHub Actions for CI (`ci.yml`), npm OIDC Trusted Publishing
  (`publish.yml` on tag `v*`, Node.js 24, `environment: npm-publish`), and
  Dependabot.
- A `files` whitelist: the package contains `index.js`, `lib/`,
  `types/index.d.ts` and this file. Examples, images and tests are no longer
  published.
- The repository URL in `package.json` is `https`.

### Removed

- `.travis.yml` and `.gitlab-ci.yml`

## [0.0.4] - 2015-12-30

The last release on npm before this changelog was kept; the commit history
of the repository says what it changed.

## [0.0.1] - 2013

First release: a session store for Connect and Express on top of CaminteJS.

[Unreleased]: https://github.com/biggora/connect-caminte/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/biggora/connect-caminte/compare/v.0.0.4...v1.0.0
[0.0.4]: https://github.com/biggora/connect-caminte/releases/tag/v.0.0.4
