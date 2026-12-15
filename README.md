[![CI](https://github.com/biggora/connect-caminte/actions/workflows/ci.yml/badge.svg)](https://github.com/biggora/connect-caminte/actions/workflows/ci.yml)
[![NPM version](https://badge.fury.io/js/connect-caminte.svg)](https://www.npmjs.com/package/connect-caminte)
# CrossDB Session Storage for [Connect](http://www.senchalabs.org/connect/)

connect-caminte is a Cross DataBase session store for [Connect](http://www.senchalabs.org/connect/) backed by [CaminteJS](http://www.gordejev.lv/)

## Supported Databases

Supports CaminteJS database adapters:

    memory, mysql, mariadb, postgres, sqlite3, firebird, mongodb, mongoose, redis,
    couchdb (nano), couchbase, rethinkdb, neo4j, arango (arangodb), cassandra, tingodb, riak

<table>
    <tr>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/memory.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/mongodb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/mysql.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/postgresql.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/sqlite.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/mariadb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/firebird.png"/></td>   
    </tr>
    <tr>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/couchdb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/rethinkdb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/redis.png"/></td> 
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/tingodb.png"/></td>      
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/neo4j.png"/></td> 
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/arangodb.png"/></td>
      <td><img width="100" src="https://github.com/biggora/caminte/raw/master/media/cassandra.png"/></td>
    </tr>
</table>

## Installation

Installation is done using the Node Package Manager (npm). If you don't have npm installed on your system you can download it from [npmjs.org](http://npmjs.org/)
To install connect-caminte in your project:

    $ npm install connect-caminte

CaminteJS has no runtime dependency of its own: install the driver of your
database in your project as well, for example

    $ npm install redis

Requires `caminte` `>=1.0.0` (installed automatically as a dependency) and Node.js 18 or newer.

## Usage (Express 4 and Express 5)

```js
const express = require('express');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const CaminteStore = require('connect-caminte')(session);
const app = express();

app.use(cookieParser());
app.use(session({
    name: 'connect.sid',
    // Never hardcode secrets: read them from the environment.
    secret: process.env.SESSION_SECRET || 'replace-me-via-SESSION_SECRET-env-var',
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 60000,      // 1 min as example
        httpOnly: true,
        sameSite: 'lax'
    },
    store: new CaminteStore({
        driver: 'redis',            // any caminte driver: memory, redis, mongo, mysql, sqlite3, ...
        collection: 'mysession',
        db: {
            host: '127.0.0.1',
            port: 6379
        },
        maxAge: 300000,             // 5 min
        clear_interval: 60,         // 1 min (0 = disabled)
        // Optional AES-256-GCM encryption of session data at rest:
        // encrypt: true,
        // encryptionSecret: process.env.SESSION_ENCRYPTION_SECRET,
    })
}));

app.get('/', function (req, res) {
    var sess = req.session;
    if (sess.views) {
        res.send('<p>views: ' + sess.views + '</p>'
            + '<p>expires in: ' + (sess.cookie.maxAge / 1000) + 's</p>');
        sess.views++;
    } else {
        sess.views = 1;
        res.send('welcome to the session demo. refresh!');
    }
});

app.listen(3000);
```

Works the same on Express 5 — the middleware stack (`cookie-parser` +
`express-session`) is router-agnostic; only swap `require('express')` for
Express 5's version.

## Options
  * `driver` Database driver name (`memory` by default)
  * `collection` Store collection to host sessions. 'session' by default.
  * `clear_interval` sec. to check expired sessions to remove on db (0 = disabled). The timer is unref()ed and never keeps the process alive.
  * `maxAge` Default session lifetime in ms (used when the session cookie carries no expiry)
  * `db`
     *  `host` server host
     *  `port` server port
     *  `database` database name (path to file for sqlite)
     *  `username` database user
     *  `password` database user password
  * `serializer` Custom serializer with `stringify`/`parse` methods (default: JSON)
  * `encrypt` Enable AES-256-GCM encryption of session data at rest (default: false)
  * `encryptionSecret` Required when `encrypt: true` — the store refuses to start (throws) without it
  * `pooling` Enable connection pooling management. Honest per driver: honoured by `mysql`/`mariadb` (pool + `connectionLimit`) and `mongo`/`mongodb` (`poolSize`/`minPoolSize`); reported as `pool_supported: false` in `stats()` for all other drivers.
  * `poolSize` Maximum pool connections (default: 10)
  * `poolMin` Minimum pool connections (honoured by the mongo driver)

## Methods

The methods `express-session` calls:

  * `get(sid, callback)` - read a session that has not expired
  * `set(sid, session, callback)` - write a session
  * `destroy(sid, callback)` - delete a session
  * `touch(sid, session, callback)` - extend the life of a session

The rest:

  * `length(callback)` - count the sessions
  * `all(callback)` - list the sessions
  * `clear(callback)` - delete every session
  * `stats(callback)` / `healthCheck(callback, {expiredThreshold})` - see Monitoring
  * `cleanup(callback)` - clear the timers
  * `shutdown(callback)` - clear the timers and close the connection; `close` is another name of it

## Events

`store.on(event, listener)` and `store.off(event, listener)`, for the
life of a session:

| Event | Arguments |
|-------|-----------|
| `create` | `sid`, the record written |
| `update` | `sid`, the record written |
| `destroy` | `sid` |
| `touch` | `sid`, the new expiry |
| `error` | the error, `sid` |
| `warning` | the error, `info` (from `healthCheck`) |

Any other event name goes to the emitter of `express-session` itself.

## What is stored

A collection (or table) named by `collection`:

```js
{
  sid: String,              // indexed, unique
  session_data: JSON,       // the session; a string with `encrypt` or a `serializer`
  expires: Date,            // indexed
  expireAfterSeconds: Number,
  ip: String,               // 'localhost' by default
  loggedIn: Number,         // 0 or 1
  user: String              // 'guest' by default
}
```

A session id has to be 16 to 128 characters of letters, digits, `-` and
`_`; anything else is refused before the database is asked.

## Documentation

- [Changelog](./CHANGELOG.md)
- [Migration guide](./docs/MIGRATION.md) - from 0.0.4 to 1.0.0
- [Express 5 compatibility](./docs/EXPRESS5-COMPAT.md)
- [Security configuration](./docs/SECURITY.md) - encryption, cookies, shutdown, pooling
- [Contributing](./CONTRIBUTING.md)

## Monitoring

`stats(callback)` returns a point-in-time snapshot (session counts,
encryption/pooling/native-TTL flags, memory usage). `healthCheck(callback, {expiredThreshold})`
verifies connectivity and warns — emitting a `'warning'` event — when the
ratio of expired sessions exceeds the threshold (default 0.5).

```js
store.on('warning', function (err, info) {
    console.error(err.message, info && info.expiredRatio);
});
store.healthCheck(function (err, healthy, info) {
    console.log('healthy:', healthy, info);
}, { expiredThreshold: 0.3 });
```

Shutdown the store (and its database connection) on process exit:

```js
store.shutdown(function () { /* connection closed */ });
// close() is an alias of shutdown()
```


## In the Wild

The following projects use connect-caminte.

If you are using connect-caminte in a project, app, or module, get on the list below
by getting in touch or submitting a pull request with changes to the README.

## CaminteJS Ecosystem

- [caminte](https://github.com/biggora/caminte) - Core cross-database ORM for Node.js
- [caminte-cli](https://github.com/biggora/caminte-cli) - CLI scaffolding tool for models, routes, tests and OpenAPI
- [caminte-generator](https://github.com/biggora/caminte-generator) - RESTful Express 5 application generator

### Recommended extensions

- [Bootstrap Fancy File Plugin](http://biggora.github.io/bootstrap-fancyfile/)
- [Bootstrap Ajax Typeahead Plugin](https://github.com/biggora/bootstrap-ajax-typeahead)
- [TrinteJS - JavaScript MVC Framework for Node.JS](http://www.trintejs.com/)
- [Middleware exposing user-agent for NodeJS](https://github.com/biggora/express-useragent)
- [2CO NodeJS adapter for 2checkout API payment gateway](https://github.com/biggora/2co)

## Author

Aleksej Gordejev (aleksej@gordejev.lv).


## License

(The MIT License)

Copyright (c) 2012 Aleksej Gordejev <aleksej@gordejev.lv>

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.


## Resources

- Visit the [author website](http://www.gordejev.lv).
- Follow [@biggora](https://twitter.com/#!/biggora) on Twitter for updates.
- Report issues on the [github issues](https://github.com/biggora/connect-caminte/issues) page.
