# Migration Guide

## Migrating from 0.0.4 to 1.0.0

The previous release on npm was `connect-caminte@0.0.4` (2015-12-30). `1.0.0`
is a major modernization requiring Node.js 18+ and `caminte@^1.0.0`.

### Node.js Version

**Minimum:** Node.js 18.x or later (`engines.node` is `>=18.0.0`).

### The caminte Core

`connect-caminte@1.0.0` depends on `caminte@^1.0.0`, which supports modern
database drivers (`redis` v6, `mongodb` v7, `mysql2` v3, `pg` v8, `sqlite3` v6,
etc.). Make sure the database driver package you use is installed in your
application alongside `connect-caminte`.

Normal installation uses the published core selected by that dependency range
and your application's lockfile. A core repository checkout or local link is
not required. For example, an application using SQLite installs:

```bash
npm install connect-caminte express-session sqlite3
npm ls connect-caminte caminte sqlite3
```

Use the driver for your selected adapter instead of sqlite3 when appropriate;
its Node.js requirements may be higher than the store's declared minimum.
Testing an unreleased core archive is a separate development procedure described
in [CONTRIBUTING.md](../CONTRIBUTING.md#published-core-and-local-core).

### ES6 Class-Based Store

The session store has been rewritten from prototype-based inheritance to
an ES6 class. The options and the methods are the same, but code that
reached into the prototype of the store has to change.

### New Methods

| Method | Description |
|--------|-------------|
| `touch(sid, session, callback)` | Extend the expiration of a session |
| `cleanup(callback)` | Clear the timers |
| `shutdown(callback)` | Clear the timers and close the connection; the callback gets `null` or an error |
| `on(event, listener)` | Listen for the events below |
| `off(event, listener)` | Remove a listener |
| `stats(callback)` | A snapshot: the counts of sessions, memory use, and what the store was configured with |
| `healthCheck(callback, { expiredThreshold })` | Says whether the store answers, and whether more than the threshold (0.5) of the sessions are expired |

`close(callback)` is another name of `shutdown`.

### Session Lifecycle Events

```js
store.on('create', function(sid, data) {
  console.log('Session created:', sid);
});

store.on('update', function(sid, data) {
  console.log('Session updated:', sid);
});

store.on('destroy', function(sid) {
  console.log('Session destroyed:', sid);
});

store.on('touch', function(sid, newExpires) {
  console.log('Session touched:', sid);
});

store.on('error', function(err, sid) {
  console.error('Session error:', err, sid);
});

store.on('warning', function(err, info) {
  // from healthCheck, when the threshold of expired sessions is exceeded
  console.warn(err.message, info.expiredRatio);
});
```

### New Configuration Options

```js
new CaminteStore({
  // The options of 0.0.4
  driver: 'mongodb',
  collection: 'session',
  db: { host: '127.0.0.1', port: 27017, database: 'myapp' },
  maxAge: 86400000,
  clear_interval: 3600,

  // New:
  encrypt: true,                           // AES-256-GCM encryption
  encryptionSecret: process.env.ENC_KEY,   // required when encrypt is set
  serializer: customSerializer,            // with stringify and parse (default: JSON)
  pooling: true,                           // for the drivers that honour it
  poolSize: 10,                            // connections at the most
  poolMin: 2                               // connections at the least (MongoDB)
});
```

### Session ID Validation

A session id is checked before anything is read from or written to the
database. It has to be 16 to 128 characters long, of letters, digits, `-`
and `_` (which is what `express-session` generates); anything else is
refused with `Invalid session ID format`, without a query.

A generator of ids of your own has to stay within that.

### Session Data Sanitization

Before a session is stored:

- Only the session's own properties are kept; the keys `__proto__`,
  `constructor` and `prototype` are dropped, every other key is kept as
  it is
- A string is cut at 10,000 characters and loses its `<script>` tags
- An array is kept in full; only its string elements are sanitized
- A plain nested object is sanitized recursively; a `Date`, a `Buffer`
  or an instance of a class (such as the session `Cookie`) is stored
  untouched

A session that holds large data should be made smaller, or stored with a
serializer of its own.

### Graceful Shutdown

The timer of `clear_interval` no longer keeps the process alive, and the
connection is closed by `shutdown`:

```js
process.on('SIGTERM', function() {
  store.shutdown(function(err) {
    if (err) console.error('Shutdown error:', err);
    process.exit(0);
  });
});
```

### Breaking Changes

1. **Node.js 18+** is required
2. **Session id validation**: an id that is not valid is an error now; it
   used to be passed on to the database
3. **Data sanitization**: the three keys above are dropped, and long
   strings are cut

### Step by Step

1. Move to Node.js 18 or later
2. Install `connect-caminte`, `express-session` and the selected database driver
   from npm; inspect the resolved core version with `npm ls caminte`
3. Add the shutdown handler to the application
4. Store and read a session, to see that the sanitization leaves your
   data as it needs it
5. (Optional) Turn encryption on for sensitive session data
6. (Optional) Listen for the events, for monitoring
