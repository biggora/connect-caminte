# Migration Guide

## Migrating from v0.0.3 to v0.0.4

### Node.js Version

**Minimum:** Node.js 18.x or later.

v0.0.4 drops support for Node.js versions below 18. If you need older Node.js support,
stay on v0.0.3.

### ES6 Class-Based Store

The session store has been rewritten from prototype-based inheritance to ES6 classes.
The public API remains the same, but if you were extending the store class, update
your code:

**Before (v0.0.3):**
```js
var CaminteStore = require('connect-caminte')(session);
var store = new CaminteStore(options, callback);
```

**After (v0.0.4):**
```js
// Same usage - no changes needed for basic usage
const CaminteStore = require('connect-caminte')(session);
const store = new CaminteStore(options, callback);
```

### New Methods

v0.0.4 adds several new methods to the session store:

| Method | Description |
|--------|-------------|
| `touch(sid, session, callback)` | Extend session expiration |
| `cleanup(callback)` | Clear timers and release resources |
| `shutdown(callback)` | Full shutdown including database connection |
| `on(event, listener)` | Listen for session lifecycle events |
| `off(event, listener)` | Remove event listener |
| `stats(callback)` | Get store statistics and memory usage |
| `healthCheck(callback)` | Check store connection health |

### Session Lifecycle Events

v0.0.4 emits events for session operations:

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
```

### New Configuration Options

v0.0.4 adds new configuration options:

```js
new CaminteStore({
  // Existing options
  driver: 'mongodb',
  collection: 'session',
  db: { host: '127.0.0.1', port: 27017, database: 'myapp' },
  maxAge: 86400000,
  clear_interval: 3600,

  // New in v0.0.4:
  encrypt: true,                           // Enable AES-256-GCM encryption
  encryptionSecret: process.env.ENC_KEY,   // Encryption key
  serializer: customSerializer,            // Custom serializer (stringify/parse)
  pooling: true,                           // Enable connection pooling
  poolSize: 10                             // Max pool connections
});
```

### Session ID Validation

v0.0.4 validates session IDs before processing. Session IDs must:
- Be 16-128 characters long
- Contain only alphanumeric characters, hyphens, or underscores
- Not contain SQL injection patterns, path traversal, or null bytes

If your application uses custom session ID generators, ensure they produce IDs
matching these constraints.

### Session Data Sanitization

v0.0.4 sanitizes session data before storage:
- Only the session's own properties are kept; the keys `__proto__`, `constructor`
  and `prototype` are dropped, every other key is kept as it is
- String values are truncated to 10,000 characters
- Script tags are removed from string values
- Arrays are kept in full, only their string elements are sanitized
- Plain nested objects are sanitized recursively; a `Date`, a `Buffer` or an
  instance of a class (such as the session `Cookie`) is stored untouched

If your sessions store large data objects, consider reducing their size or
using a custom serializer.

### Graceful Shutdown

v0.0.4 requires explicit cleanup to prevent memory leaks:

```js
// On application shutdown
process.on('SIGTERM', function() {
  store.shutdown(function(err) {
    if (err) console.error('Shutdown error:', err);
    process.exit(0);
  });
});
```

### Breaking Changes

1. **Node.js 18+ required** - Drop support for older versions
2. **Session ID validation** - Invalid session IDs now return errors instead of being silently accepted
3. **Data sanitization** - Session data is sanitized, which may strip certain keys or truncate values

### Step-by-Step Migration

1. Update Node.js to 18.x or later
2. Update the package: `npm install connect-caminte@latest`
3. Add shutdown handling to your application
4. Test session creation/retrieval to ensure data sanitization doesn't affect your data
5. (Optional) Enable encryption for sensitive session data
6. (Optional) Add event listeners for monitoring
