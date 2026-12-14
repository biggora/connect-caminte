# Contributing to connect-caminte

connect-caminte is its own repository, next to `caminte`, `caminte-cli` and
`caminte-generator`.

## Getting started

Working on the repository needs Node.js 20.19 or newer (the package runs on
Node.js 18 or newer) and npm.

```bash
git clone https://github.com/biggora/connect-caminte.git
cd connect-caminte
npm install
```

The store needs the current `caminte` core. The `caminte@0.4.1` on npm is
the code of 2018 and does not work with the drivers of today. To work on
the store against the core you are changing, link it:
on Windows `mklink /J node_modules\caminte ..\caminte`, elsewhere
`npm link ../caminte`. Remove the link before you run `npm install` here.

## Before you open a pull request

```bash
npm run lint          # ESLint; it must end without an error
npm test              # features, security, Express compatibility, integration, types
```

`npm test` includes the integration suite. It connects to Redis and MongoDB
on `127.0.0.1:6379` and `127.0.0.1:27017`; move the ports with
`CC_REDIS_PORT` and `CC_MONGO_PORT`. Without the servers the suite skips
its tests and says so, so run it once with the servers up before you open
the pull request.

The suites on their own: `npm run test:features`, `npm run test:security`,
`npm run test:express`, `npm run test:integration`, `npm run check:types`.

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

The package declares the MIT license. By contributing, you agree that your
contributions will be licensed under it as well.
