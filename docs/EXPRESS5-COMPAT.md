# Express 5 Compatibility Guide

## Overview

connect-caminte v0.0.4 is compatible with both Express 4 and Express 5. The session store
uses the `express-session` middleware, which maintains a stable API across Express versions.

## Express 4 (Current Stable)

```js
const express = require('express');
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);

const app = express();

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: new CaminteStore({
    driver: 'mongodb',
    db: { host: '127.0.0.1', port: 27017, database: 'myapp' },
    maxAge: 86400000,
    clear_interval: 3600
  })
}));
```

## Express 5

Express 5 uses the same `express-session` middleware. The only changes are in the
Express framework itself (routing, middleware chaining), not in the session store API.

```js
const express = require('express');
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);

const app = express();

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: new CaminteStore({
    driver: 'mongodb',
    db: { host: '127.0.0.1', port: 27017, database: 'myapp' },
    maxAge: 86400000,
    clear_interval: 3600
  })
}));
```

## Key Compatibility Notes

### Store Constructor

The store factory accepts either the `express-session` module or the Express module:

```js
// Both work:
const CaminteStore = require('connect-caminte')(session);        // express-session
const CaminteStore = require('connect-caminte')(express);        // Express 3 (legacy)
```

Internally, the factory resolves the Store base class:

```js
const Store = connect.Store || connect.session.Store;
```

This ensures compatibility with:
- Express 3: `express.session.Store`
- Express 4: `session.Store` (from express-session)
- Express 5: `session.Store` (from express-session)

### Express 5 Breaking Changes (Not Affecting Sessions)

These Express 5 changes do NOT affect the session store:

| Change | Impact on Sessions |
|--------|-------------------|
| `app.del()` removed | None |
| `req.host` returns hostname only | None |
| `req.query` is a getter | None |
| Path route matching updated | None |
| Promise-based middleware | None - session middleware is sync |

### Required Methods

connect-caminte implements all methods required by `express-session`:

| Method | Status | Description |
|--------|--------|-------------|
| `get(sid, callback)` | Implemented | Retrieve session |
| `set(sid, session, callback)` | Implemented | Store session |
| `destroy(sid, callback)` | Implemented | Remove session |
| `touch(sid, session, callback)` | Implemented | Extend expiration |
| `length(callback)` | Implemented | Count sessions |
| `clear(callback)` | Implemented | Remove all sessions |
| `all(callback)` | Implemented | List all sessions |

### TypeScript Support

TypeScript type definitions are included at `types/index.d.ts`. These work with
both Express 4 and Express 5 TypeScript definitions.

## Testing Express 5 Compatibility

```bash
# Install Express 5
npm install express@5

# Run the session store tests
npm test

# Run with a specific database driver
CAMINTE_DRIVER=mongodb npm test
```

## Troubleshooting

### "Store is not a constructor"

Ensure you pass the `express-session` module (not Express itself) to the factory:

```js
// Correct
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);

// Incorrect (Express 4/5)
const express = require('express');
const CaminteStore = require('connect-caminte')(express); // Won't work
```

### Session Not Persisting

Check that `resave` and `saveUninitialized` are set:

```js
app.use(session({
  resave: false,            // Required in Express 4/5
  saveUninitialized: false, // Recommended for security
  // ...
}));
```

### Cookie Not Set in Express 5

Ensure `cookie.secure` is only `true` when using HTTPS:

```js
cookie: {
  secure: process.env.NODE_ENV === 'production', // Only in production with HTTPS
  httpOnly: true,
  sameSite: 'lax'
}
```
