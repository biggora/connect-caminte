# Express 5 Compatibility Guide

## Overview

The session store in this repository works with Express 4 and with
Express 5. It is not published yet: the `connect-caminte@0.0.4` on npm is
the code of 2015. The store is built on the `express-session` middleware,
whose API is the same on both.

## Express 4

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

The same code, with Express 5 in place of Express 4:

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

The factory takes the `express-session` module, and finds the `Store`
class on it:

```js
const CaminteStore = require('connect-caminte')(session);   // express-session
```

Inside, it is `connect.Store || connect.session.Store`: the second name
is where Express 3 kept the class (`express.session.Store`). Express 4
and Express 5 have no session module of their own, so passing the
Express module to the factory does not work on them.

### Express 5 Changes That Do Not Reach the Store

| Change | Effect on the store |
|--------|---------------------|
| `app.del()` removed | None |
| `req.host` is the host name alone | None |
| `req.query` is a getter | None |
| Route matching (`:name` takes one segment; `{.:format}` and so on) | None: the store has no route |
| Middleware may return a promise | None: `express-session` calls the store with callbacks |

### The Methods express-session Asks For

| Method | What it does |
|--------|--------------|
| `get(sid, callback)` | Reads a session that has not expired |
| `set(sid, session, callback)` | Writes a session |
| `destroy(sid, callback)` | Deletes a session |
| `touch(sid, session, callback)` | Extends the life of a session |
| `length(callback)` | Counts the sessions |
| `clear(callback)` | Deletes every session |
| `all(callback)` | Lists the sessions |

### TypeScript

The type definitions are in `types/index.d.ts`. They describe the store
and its options; they do not depend on the types of Express.

## How Express 5 Is Tested

`test/express-compat.test.js` runs the same suite of requests twice: on
`express` 4 (the dependency `express`) and on Express 5 (the dependency
`express5`, an alias of `express@^5`). `npm test` runs it; on its own:

```bash
npm run test:express
```

## Troubleshooting

### "Store is not a constructor" or "Class extends value undefined"

The factory was given the Express module instead of `express-session`:

```js
// Correct
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);

// Wrong on Express 4 and 5
const express = require('express');
const CaminteStore = require('connect-caminte')(express);
```

### Session Not Persisting

Check that `resave` and `saveUninitialized` are set as you mean them, and
that the database of the `driver` is reachable: a store that cannot
connect logs the error and answers every request with an error.

```js
app.use(session({
  resave: false,
  saveUninitialized: false,
  // ...
}));
```

### Cookie Not Set in Express 5

A `secure` cookie goes out over HTTPS only:

```js
cookie: {
  secure: process.env.NODE_ENV === 'production', // Only in production with HTTPS
  httpOnly: true,
  sameSite: 'lax'
}
```
