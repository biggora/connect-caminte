# Security Configuration Guide

## Overview

connect-caminte includes several security features to protect session data.
This guide covers configuration best practices for production deployments.

## Session Secret

The session secret is used by `express-session` to sign the session ID cookie.
It is NOT the same as the encryption secret.

```js
app.use(session({
  secret: process.env.SESSION_SECRET, // Use environment variable
  // ...
}));
```

Generate a strong secret:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**Never** hardcode secrets in source code. Use environment variables or a
secrets manager.

## Session Encryption

The version in this repository encrypts session data at rest with
AES-256-GCM. It is not published yet: the `connect-caminte@0.0.4` on npm
does not have it. When enabled, all session data is encrypted before
being stored in the database.

```js
const store = new CaminteStore({
  driver: 'mongodb',
  db: { host: '127.0.0.1', database: 'myapp' },
  encrypt: true,
  encryptionSecret: process.env.SESSION_ENCRYPTION_KEY
});
```

### How It Works

1. Session data is serialized to JSON
2. JSON string is encrypted with AES-256-GCM using a random 12-byte IV
3. Encrypted data is stored as `iv:authTag:ciphertext` (base64-encoded)
4. On retrieval, data is decrypted and deserialized

### Key Requirements

- The encryption secret can be any string (it's hashed to 32 bytes via SHA-256)
- Use a strong, random secret (at least 32 characters)
- If you change the secret, all existing sessions become unreadable

### When to Enable Encryption

Enable encryption when:
- Session data contains sensitive user information
- The database is shared with other applications
- Compliance requirements mandate data-at-rest encryption
- Database backups might be accessed by unauthorized users

## Cookie Security

Configure `express-session` cookies for security:

```js
app.use(session({
  cookie: {
    httpOnly: true,                              // Prevent JavaScript access
    secure: process.env.NODE_ENV === 'production', // HTTPS only in production
    sameSite: 'lax',                              // CSRF protection
    maxAge: 1800000,                              // 30 minutes
    domain: '.example.com'                         // Restrict to your domain
  },
  name: 'myapp.sid',           // Custom cookie name (avoid default 'connect.sid')
  // ...
}));
```

### Cookie Settings Explained

| Setting | Recommended | Why |
|---------|-------------|-----|
| `httpOnly` | `true` | Prevents XSS attacks from reading session cookies |
| `secure` | `true` (production) | Ensures cookies are only sent over HTTPS |
| `sameSite` | `'lax'` or `'strict'` | Prevents CSRF attacks |
| `maxAge` | 30 min - 24 hours | Limits session lifetime |
| `name` | Custom name | Hides the framework identity |

## Session ID Security

connect-caminte validates all session IDs before processing:

- **Length**: 16-128 characters
- **Characters**: letters, digits, hyphens and underscores only
- **Everything else is refused**, before the database is asked: an id with
  a quote, a slash, a null byte or a script tag fails that one check

An invalid session id gets an error (`Invalid session ID format`) without
a query, so nothing from a cookie reaches the database.

## Data Sanitization

Session data is sanitized before storage:

- **Key filtering**: Only the session's own properties are kept; `__proto__`, `constructor` and `prototype` are dropped
- **String truncation**: String values limited to 10,000 characters
- **Script removal**: `<script>` tags are stripped from string values
- **Arrays**: Kept in full; their string elements are sanitized
- **Recursive**: Plain nested objects are sanitized at all levels; `Date`, `Buffer` and class instances are stored untouched

## Session Expiration

### Timer-Based Cleanup

The `clear_interval` option runs periodic cleanup of expired sessions:

```js
const store = new CaminteStore({
  clear_interval: 3600 // Check every hour
});
```

### Native TTL (Recommended for MongoDB/Redis)

For MongoDB and Redis, native TTL is more efficient than timer-based cleanup:

**MongoDB**: A TTL index is created on the `expires` field once the
store is connected. MongoDB's background thread removes expired documents
every 60 seconds.

**Redis**: On a server of 7.4 or later, every `set()` sets a per-field
expiry on the session hash (`HEXPIRE`). On an older server the store
finds that out and leaves the expiry to `clear_interval`.

## Graceful Shutdown

Prevent resource leaks by shutting down the store properly:

```js
const store = new CaminteStore(options);

// Handle shutdown signals
['SIGTERM', 'SIGINT'].forEach(function(signal) {
  process.on(signal, function() {
    store.shutdown(function(err) {
      if (err) console.error('Shutdown error:', err);
      process.exit(err ? 1 : 0);
    });
  });
});
```

## Monitoring

Use the `stats()` method to monitor session store health:

```js
// Health check endpoint
app.get('/health/sessions', function(req, res) {
  store.stats(function(err, stats) {
    if (err) {
      res.status(500).json({ status: 'error', message: err.message });
      return;
    }
    res.json({
      status: 'ok',
      sessions: {
        total: stats.totalSessions,
        active: stats.activeSessions,
        expired: stats.expiredSessions
      },
      memory: {
        heapUsed: Math.round(stats.memoryUsage.heapUsed / 1024 / 1024) + 'MB'
      },
      uptime: Math.round(stats.uptime) + 's'
    });
  });
});
```

## Connection Pooling

Enable connection pooling for databases that support it:

```js
const store = new CaminteStore({
  driver: 'mysql',
  db: { host: '127.0.0.1', database: 'myapp', username: 'app', password: '...' },
  pooling: true,
  poolSize: 10  // Max connections
});
```

The pool options are passed on only where the caminte adapters honour
them: `mysql` and `mariadb` (`pool`, `connectionLimit`), and `mongo`,
`mongodb` and `mongoose` (`poolSize`, `minPoolSize`). On every other
driver nothing is passed on, and `stats()` reports `pool_supported: false`.

## Production Checklist

- [ ] Session secret loaded from environment variable
- [ ] Encryption enabled for sensitive data
- [ ] Encryption secret loaded from environment variable
- [ ] Cookie `httpOnly` set to `true`
- [ ] Cookie `secure` set to `true` (with HTTPS)
- [ ] Cookie `sameSite` set to `'lax'` or `'strict'`
- [ ] Custom cookie name configured
- [ ] Session max age set appropriately
- [ ] `clear_interval` or native TTL configured
- [ ] Graceful shutdown handler implemented
- [ ] Health check endpoint configured
- [ ] `resave: false` set on express-session
- [ ] `saveUninitialized: false` set on express-session

## Complete Production Example

```js
const express = require('express');
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);

const app = express();

const store = new CaminteStore({
  driver: 'mongodb',
  collection: 'sessions',
  db: {
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT, 10) || 27017,
    database: process.env.DB_NAME
  },
  maxAge: 1800000,       // 30 minutes
  clear_interval: 3600,  // Cleanup every hour
  encrypt: true,
  encryptionSecret: process.env.SESSION_ENCRYPTION_KEY,
  pooling: true,
  poolSize: 10
});

app.use(session({
  secret: process.env.SESSION_SECRET,
  name: 'myapp.sid',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 1800000
  },
  store: store
}));

// Graceful shutdown
['SIGTERM', 'SIGINT'].forEach(function(signal) {
  process.on(signal, function() {
    store.shutdown(function() { process.exit(0); });
  });
});

app.listen(process.env.PORT || 3000);
```
