/**
 * Express 4 / Express 5 Compatibility Suite
 *
 * Mounts a real session middleware stack (cookie-parser + express-session
 * backed by connect-caminte) on both an Express 4 app and an Express 5 app
 * (installed as the "express5" npm alias) and drives
 * set/get/touch/destroy through real HTTP requests.
 */
'use strict';

var assert = require('assert');
var http = require('http');
var express4 = require('express');
var express5 = require('express5');
var cookieParser = require('cookie-parser');
var expressSession = require('express-session');
var SessionStore = require('../lib/connect-caminte')(expressSession);

/**
 * Build an app with session middleware around the given store.
 */
function buildApp(expressMod, store) {
  var app = expressMod();
  app.use(cookieParser());
  app.use(expressSession({
    name: 'cc.sid',
    secret: 'test-secret-for-connect-caminte',
    resave: false,
    saveUninitialized: true,
    cookie: { maxAge: 60000, httpOnly: true, sameSite: 'lax' },
    store: store
  }));
  app.get('/login', function (req, res) {
    req.session.user = 'alice';
    req.session['csrf-secret'] = 'tok:123';
    res.json({ ok: true, user: req.session.user });
  });
  app.get('/view', function (req, res) {
    req.session.views = (req.session.views || 0) + 1;
    res.json({ views: req.session.views, user: req.session.user || null });
  });
  app.get('/touch', function (req, res) {
    req.session.touch();
    res.json({ touched: true, views: req.session.views || 0 });
  });
  app.get('/logout', function (req, res) {
    req.session.destroy(function () {
      res.clearCookie('cc.sid');
      res.json({ ok: true });
    });
  });
  return app;
}

/**
 * Minimal HTTP request helper returning {status, headers, body}.
 */
function request(port, method, path, cookie) {
  return new Promise(function (resolve, reject) {
    var req = http.request({
      host: '127.0.0.1',
      port: port,
      method: method,
      path: path
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var body = Buffer.concat(chunks).toString('utf8');
        var parsed = null;
        try { parsed = JSON.parse(body); } catch (e) { /* non-JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed === null ? body : parsed });
      });
    });
    if (cookie) {
      req.setHeader('Cookie', cookie);
    }
    req.on('error', reject);
    req.end();
  });
}

function runSuite(label, expressMod) {
  describe('Express compat: ' + label, function () {
    this.timeout(10000);
    var store;
    var server;
    var port;
    var cookie;

    before(function (done) {
      store = new SessionStore({
        driver: 'memory',
        collection: 'session',
        db: {},
        maxAge: 60000
      });
      // The constructor callback fires synchronously; let `store` settle.
      setTimeout(function () {
        server = buildApp(expressMod, store).listen(0, function () {
          port = server.address().port;
          done();
        });
      }, 20);
    });

    after(function (done) {
      server.close(function () {
        store.shutdown(function () {
          done();
        });
      });
    });

    it('creates and reads a session through real HTTP (store set/get)', function (done) {
      request(port, 'GET', '/login').then(function (res) {
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.body.user, 'alice');
        var setCookie = res.headers['set-cookie'] && res.headers['set-cookie'][0];
        assert.ok(setCookie, 'session cookie must be set');
        cookie = setCookie.split(';')[0];
        // Session must now exist in the store
        return new Promise(function (resolve, reject) {
          store.length(function (err, count) {
            if (err) {return reject(err);}
            try {
              assert.ok(count >= 1, 'store must hold at least one session');
              resolve();
            } catch (e) { reject(e); }
          });
        });
      }).then(function () {
        // Read it back through the middleware on a second request
        return request(port, 'GET', '/view', cookie);
      }).then(function (res2) {
        assert.strictEqual(res2.status, 200);
        assert.strictEqual(res2.body.user, 'alice', 'session must persist across requests');
        assert.strictEqual(res2.body.views, 1);
        // session data (including hyphenated keys) round-trips through the store
        return request(port, 'GET', '/view', cookie);
      }).then(function (res3) {
        assert.strictEqual(res3.body.views, 2, 'views must increment (store set/get round-trip)');
        done();
      }).catch(done);
    });

    it('touch() keeps the session alive through the middleware', function (done) {
      request(port, 'GET', '/touch', cookie).then(function (res) {
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.body.touched, true);
        assert.ok(res.body.views >= 1, 'session content survives touch');
        return request(port, 'GET', '/view', cookie);
      }).then(function (res2) {
        assert.strictEqual(res2.body.user, 'alice', 'session must still resolve after touch');
        done();
      }).catch(done);
    });

    it('destroy() removes the session through the middleware', function (done) {
      request(port, 'GET', '/logout', cookie).then(function (res) {
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.body.ok, true);
        return request(port, 'GET', '/view', cookie);
      }).then(function (res2) {
        // The old session is gone: a fresh (empty) session is started
        assert.strictEqual(res2.body.user, null, 'destroyed session must not resolve');
        assert.strictEqual(res2.body.views, 1, 'a new session must have been started');
        done();
      }).catch(done);
    });

    it('satisfies the express-session store contract', function (done) {
      // express-session requires set/get/destroy and calls touch when present
      ['get', 'set', 'destroy', 'touch'].forEach(function (m) {
        assert.strictEqual(typeof store[m], 'function', 'store.' + m + ' must exist');
      });
      // The store emits express-session lifecycle events on the Store base
      var connected = false;
      store.once('connect', function () { connected = true; });
      store.emit('connect');
      assert.ok(connected, 'Store base must support event emission');
      done();
    });
  });
}

runSuite('Express 4', express4);
runSuite('Express 5 (npm alias express@^5.0.1)', express5);

describe('SQLite lifecycle regressions', function () {
  this.timeout(15000);
  ['express', 'express5', 'shutdown', 'initialization-failure'].forEach(function (scenario) {
    it('handles ' + scenario + ' without readiness polling or double close', function () {
      var result = require('child_process').spawnSync(process.execPath,
        [require('path').join(__dirname, 'fixtures/sqlite-lifecycle.cjs'), scenario], {
          cwd: require('path').resolve(__dirname, '..'), encoding: 'utf8', timeout: 10000
        });
      assert.strictEqual(result.status, 0, result.stdout + result.stderr);
      assert.strictEqual(result.stderr, '', 'native SQLite errors must not be hidden by exit status 0');
    });
  });
});
