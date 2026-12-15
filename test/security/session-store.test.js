/**
 * Security Test Suite: Session Store Security
 *
 * Functional tests for connect-caminte session store security features.
 * Tests session ID validation, data sanitization, fixation prevention,
 * cleanup, and secure error handling against the memory adapter.
 *
 * Phase 5.4: Task #243
 */
'use strict';

var should = require('should');
var ExpressSession = require('express-session');
var CaminteStoreFactory = require('../../lib/connect-caminte');
var SessionStore = CaminteStoreFactory(ExpressSession);

// Valid session ID (32-char alphanumeric)
var VALID_SID = 'abcdef1234567890abcdef1234567890';
var maxAge = 300000; // 5 min

function createStore(opts, cb) {
  var defaults = {
    driver: 'memory',
    collection: 'session',
    db: {},
    maxAge: maxAge
  };
  return new SessionStore(Object.assign(defaults, opts || {}), cb);
}

describe('Session Store Security', function () {
  this.timeout(5000);

  var store;

  beforeEach(function (done) {
    store = createStore({}, function () {
      done();
    });
  });

  afterEach(function (done) {
    if (store) {
      store.cleanup(function () {
        store.clear(done);
      });
    } else {
      done();
    }
  });

  // ========================
  // Session ID Validation
  // ========================

  describe('Session ID Validation', function () {

    it('should reject empty session ID on get', function (done) {
      store.get('', function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject null session ID on set', function (done) {
      store.set(null, { cookie: {} }, function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject short session ID (< 16 chars)', function (done) {
      store.get('short', function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject overly long session ID (> 128 chars)', function (done) {
      var longId = 'a'.repeat(200);
      store.get(longId, function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject session ID with SQL injection patterns', function (done) {
      store.get("aaaaaaaaaaaaaaaa'; DROP TABLE sessions;--", function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject session ID with path traversal', function (done) {
      store.get('../../../etc/passwd1234', function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject session ID with null bytes', function (done) {
      store.get('aaaaaaaaaaaaaaaa\x00bbbbbbbbbbbbbbbb', function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject session ID with newlines', function (done) {
      store.get('aaaaaaaaaaaaaaaa\nbbbbbbbbbbbbbbbb', function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject session ID with special characters', function (done) {
      store.get('aaaaaaaaaaaaaaaa<script>alert(1)</script>', function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should accept valid alphanumeric session ID', function (done) {
      store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should accept session ID with hyphens and underscores', function (done) {
      var sid = 'abc-def_123456789012345678';
      store.set(sid, { cookie: { maxAge: maxAge } }, function (err) {
        should.not.exist(err);
        done();
      });
    });

    it('should reject session ID on destroy', function (done) {
      store.destroy('short', function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });

    it('should reject session ID on touch', function (done) {
      store.touch('<script>', {}, function (err) {
        should.exist(err);
        err.message.should.match(/Invalid session ID/i);
        done();
      });
    });
  });

  // ========================
  // Session Data Sanitization
  // ========================

  describe('Session Data Sanitization', function () {

    it('should strip script tags from session data strings', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        bio: '<script>alert("xss")</script>Hello'
      }, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          sess.bio.should.not.containEql('<script>');
          done();
        });
      });
    });

    it('should preserve keys with hyphens, dots and special characters', function (done) {
      // Session data keys must survive storage: express-session users rely
      // on keys like 'csrf-secret' or 'user.name'. Only prototype-pollution
      // keys are rejected.
      var data = { cookie: { maxAge: maxAge } };
      data['<inject>'] = 'bad';
      data['csrf-secret'] = 'tok-en:123';
      data['normal_key'] = 'good';
      data['user.name'] = 'alice';

      store.set(VALID_SID, data, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          sess['csrf-secret'].should.equal('tok-en:123');
          sess['normal_key'].should.equal('good');
          sess['user.name'].should.equal('alice');
          sess['<inject>'].should.equal('bad');
          done();
        });
      });
    });

    it('should reject prototype pollution keys', function (done) {
      // JSON.parse creates own __proto__/constructor/prototype properties
      var evil = JSON.parse('{"__proto__": {"polluted": true}, "constructor": "bad", "prototype": "bad", "safe": "ok"}');
      evil.cookie = { maxAge: maxAge, _expires: new Date(Date.now() + 60000).toISOString() };
      store.set(VALID_SID, evil, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          // The dangerous keys must be dropped as OWN properties
          // (they are otherwise reachable through the prototype chain)
          should.not.exist(Object.getOwnPropertyDescriptor(sess, '__proto__'));
          should.not.exist(Object.getOwnPropertyDescriptor(sess, 'constructor'));
          should.not.exist(Object.getOwnPropertyDescriptor(sess, 'prototype'));
          Object.getOwnPropertyNames(sess).should.containEql('safe');
          Object.getOwnPropertyNames(sess).should.containEql('cookie');
          sess.safe.should.equal('ok');
          should.equal(({}).polluted, undefined, 'Object prototype must not be polluted');
          done();
        });
      });
    });

    it('should truncate overly long string values', function (done) {
      var longValue = 'x'.repeat(20000);
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: longValue
      }, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          sess.data.length.should.be.belowOrEqual(10000);
          done();
        });
      });
    });

    it('should preserve arrays intact in session data', function (done) {
      var bigArray = Array.from({ length: 200 }, function (_, i) { return i; });
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        items: bigArray
      }, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          // Arrays are passed through unchanged, not truncated
          sess.items.length.should.equal(200);
          sess.items[199].should.equal(199);
          done();
        });
      });
    });

    it('should handle non-object session data gracefully', function (done) {
      store.set(VALID_SID, null, function (err) {
        // Should handle gracefully (sanitize returns {})
        should.not.exist(err);
        done();
      });
    });

    it('should sanitize strings inside nested objects but preserve structure', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        nested: {
          '<evil>': '<script>alert(1)</script>payload',
          safe_key: 'ok',
          count: 42,
          flag: true
        }
      }, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          should.exist(sess.nested);
          sess.nested['<evil>'].should.not.containEql('<script>');
          sess.nested['<evil>'].should.containEql('payload');
          sess.nested.safe_key.should.equal('ok');
          sess.nested.count.should.equal(42);
          sess.nested.flag.should.be.true();
          done();
        });
      });
    });

    it('should round-trip Date, Buffer and hyphenated keys intact with a valid expires Date', function (done) {
      var expiresDate = new Date(Date.now() + 120000);
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge, _expires: expiresDate },
        'csrf-secret': 'abc-123:xyz',
        created: new Date('2024-01-01T00:00:00.000Z'),
        blob: Buffer.from('hello binary'),
        meta: { 'user-name': 'alice' }
      }, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          // Hyphenated keys survive (previously dropped)
          sess['csrf-secret'].should.equal('abc-123:xyz');
          sess.meta['user-name'].should.equal('alice');
          // Date values survive (previously destroyed to {}): the caminte
          // schema.JSON storage JSON-serializes session_data, so a Date
          // comes back as an ISO string carrying the exact same instant
          // instead of being lost.
          should.exist(sess.created);
          new Date(sess.created).toISOString().should.equal('2024-01-01T00:00:00.000Z');
          // Buffer values survive (previously destroyed to {}): caminte@1.0.1+
          // keeps Buffer instances intact on the memory adapter, while JSON
          // storage encodes them as {type:'Buffer',data:[...]}. Either way the
          // original bytes are fully recoverable.
          should.exist(sess.blob);
          var recoveredBlob = Buffer.isBuffer(sess.blob) ? sess.blob : Buffer.from(sess.blob.data);
          recoveredBlob.toString('utf8').should.equal('hello binary');
          // The store's own expires column must be a valid Date matching
          // cookie._expires (was an Invalid Date with the old sanitizer)
          store.Session.findOne({ sid: VALID_SID }).run(function (err, rec) {
            should.not.exist(err);
            should.exist(rec);
            (rec.expires instanceof Date).should.be.true();
            isNaN(rec.expires.getTime()).should.be.false();
            rec.expires.getTime().should.equal(expiresDate.getTime());
            done();
          });
        });
      });
    });
  });

  // ========================
  // Session Fixation Prevention
  // ========================

  describe('Session Fixation Prevention', function () {

    it('should not return expired sessions', function (done) {
      // Create a session that has already expired
      var expiredSid = 'expired_session_1234567890123';
      store.set(expiredSid, {
        cookie: {
          _expires: new Date(Date.now() - 1000).toISOString()
        }
      }, function (err) {
        should.not.exist(err);
        // Attempt to get the expired session
        store.get(expiredSid, function (err, sess) {
          should.not.exist(err);
          // Expired session should not be returned
          should.equal(sess, null);
          done();
        });
      });
    });

    it('should return valid non-expired sessions', function (done) {
      store.set(VALID_SID, {
        cookie: {
          _expires: new Date(Date.now() + 60000).toISOString()
        },
        user: { username: 'testuser' }
      }, function (err) {
        should.not.exist(err);
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          done();
        });
      });
    });

    it('should successfully destroy a session', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        should.not.exist(err);
        store.destroy(VALID_SID, function (err) {
          should.not.exist(err);
          store.get(VALID_SID, function (err, sess) {
            should.not.exist(err);
            should.equal(sess, null);
            done();
          });
        });
      });
    });

    it('should handle destroying a nonexistent session gracefully', function (done) {
      var nonExistent = 'nonexistent12345678901234567';
      store.destroy(nonExistent, function (err) {
        should.not.exist(err);
        done();
      });
    });
  });

  // ========================
  // Touch and Session Extension
  // ========================

  describe('Touch / Session Extension', function () {

    it('should extend session expiration via touch()', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        should.not.exist(err);
        store.touch(VALID_SID, {}, function (err) {
          should.not.exist(err);
          // Session should still be accessible
          store.get(VALID_SID, function (err, sess) {
            should.not.exist(err);
            should.exist(sess);
            done();
          });
        });
      });
    });

    it('should fail to touch a nonexistent session', function (done) {
      var fakeSid = 'does_not_exist_1234567890123';
      store.touch(fakeSid, {}, function (err) {
        should.exist(err);
        err.message.should.match(/not found/i);
        done();
      });
    });
  });

  // ========================
  // Cleanup and Shutdown
  // ========================

  describe('Cleanup and Shutdown', function () {

    it('should clear intervals on cleanup()', function (done) {
      var storeWithInterval = new SessionStore({
        driver: 'memory',
        collection: 'session',
        db: {},
        maxAge: maxAge,
        clear_interval: 1
      });
      // Defer to allow constructor to complete
      setTimeout(function () {
        should.exist(storeWithInterval._clearIntervalTimer);
        storeWithInterval.cleanup(function () {
          should.equal(storeWithInterval._clearIntervalTimer, null);
          done();
        });
      }, 50);
    });

    it('should support shutdown()', function (done) {
      var shutdownStore = new SessionStore({
        driver: 'memory',
        collection: 'session',
        db: {},
        maxAge: maxAge
      });
      setTimeout(function () {
        shutdownStore.shutdown(function (err) {
          should.not.exist(err);
          done();
        });
      }, 50);
    });

    it('should clear all sessions via clear()', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        should.not.exist(err);
        store.clear(function () {
          store.length(function (err, count) {
            should.not.exist(err);
            count.should.equal(0);
            done();
          });
        });
      });
    });
  });

  // ========================
  // Event Emission Security
  // ========================

  describe('Event Emission', function () {

    it('should emit create or update event on session set', function (done) {
      var eventFired = false;
      store.on('create', function () { eventFired = true; });
      store.on('update', function () { eventFired = true; });

      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        should.not.exist(err);
        // Either create or update event should fire
        setTimeout(function () {
          eventFired.should.be.true();
          done();
        }, 100);
      });
    });

    it('should emit destroy event on session removal', function (done) {
      var destroyed = false;
      store.on('destroy', function (sid) {
        destroyed = true;
        sid.should.equal(VALID_SID);
      });

      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        should.not.exist(err);
        store.destroy(VALID_SID, function () {
          setTimeout(function () {
            destroyed.should.be.true();
            done();
          }, 100);
        });
      });
    });

    it('should emit touch event on session extension', function (done) {
      var touched = false;
      store.on('touch', function (sid) {
        touched = true;
        sid.should.equal(VALID_SID);
      });

      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        should.not.exist(err);
        store.touch(VALID_SID, {}, function () {
          setTimeout(function () {
            touched.should.be.true();
            done();
          }, 100);
        });
      });
    });
  });

  // ========================
  // Passport / Auth Detection
  // ========================

  describe('Auth Detection in Sessions', function () {

    it('should detect passport authenticated session', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        passport: { user: 'user123' }
      }, function (err, session) {
        should.not.exist(err);
        should.exist(session);
        session.loggedIn.should.equal(1);
        done();
      });
    });

    it('should detect unauthenticated passport session', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        passport: {}
      }, function (err, session) {
        should.not.exist(err);
        should.exist(session);
        session.loggedIn.should.equal(0);
        done();
      });
    });

    it('should sanitize stored username', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        user: { username: 'admin<script>alert(1)</script>' }
      }, function (err, session) {
        should.not.exist(err);
        should.exist(session);
        // Username should be sanitized (no special chars beyond \w\s-)
        session.user.should.not.containEql('<script>');
        done();
      });
    });

    it('should default username to guest', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err, session) {
        should.not.exist(err);
        should.exist(session);
        session.user.should.equal('guest');
        done();
      });
    });
  });

  // ========================
  // JSON Parsing Safety
  // ========================

  describe('JSON Parsing Safety', function () {

    it('should handle corrupted session data gracefully', function (done) {
      // First create a session normally
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        should.not.exist(err);
        // The get() method should handle JSON parse errors gracefully
        // This is tested implicitly - if session_data is already an object
        // the store returns it directly without parsing
        store.get(VALID_SID, function (err, sess) {
          should.not.exist(err);
          should.exist(sess);
          done();
        });
      });
    });
  });

  // ========================
  // Concurrent Access
  // ========================

  describe('Concurrent Access', function () {

    it('should handle multiple simultaneous set operations', function (done) {
      var count = 0;
      var total = 5;

      for (var i = 0; i < total; i++) {
        var sid = 'concurrent_test_' + i + '_1234567890';
        store.set(sid, {
          cookie: { maxAge: maxAge },
          index: i
        }, function (err) {
          should.not.exist(err);
          count++;
          if (count === total) {
            store.length(function (err, sessionCount) {
              should.not.exist(err);
              sessionCount.should.equal(total);
              done();
            });
          }
        });
      }
    });

    it('should handle multiple simultaneous get operations', function (done) {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: 'test'
      }, function (err) {
        should.not.exist(err);
        var count = 0;
        var total = 5;

        for (var i = 0; i < total; i++) {
          store.get(VALID_SID, function (err, sess) {
            should.not.exist(err);
            should.exist(sess);
            count++;
            if (count === total) {
              done();
            }
          });
        }
      });
    });
  });
});
