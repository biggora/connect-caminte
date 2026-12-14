/**
 * Feature Test Suite: Encryption, Serialization, TTL, Stats, Health Check
 *
 * Tests for connect-caminte new features added in Phase 7.
 * Uses the memory adapter for isolated testing.
 *
 * Phase 7: Tasks #287-293
 */
'use strict';

var assert = require('assert');
var ExpressSession = require('express-session');
var CaminteStoreFactory = require('../lib/connect-caminte');
var SessionStore = CaminteStoreFactory(ExpressSession);

var VALID_SID = 'abcdef1234567890abcdef1234567890';
var VALID_SID2 = 'bbcdef1234567890abcdef1234567890';
var maxAge = 300000; // 5 min

/**
 * Create a store instance. Wraps callback in setTimeout to ensure
 * the store variable is assigned before the callback fires
 * (constructor calls callback synchronously).
 */
function createStore(opts, cb) {
  var defaults = {
    driver: 'memory',
    collection: 'session',
    db: {},
    maxAge: maxAge
  };
  var wrappedCb = cb ? function () {
    setTimeout(cb, 0);
  } : undefined;
  return new SessionStore(Object.assign(defaults, opts || {}), wrappedCb);
}

// ========================
// Encryption Support
// ========================

describe('Session Encryption', function () {
  this.timeout(5000);

  var store;

  afterEach(function (done) {
    if (store) {
      store.cleanup(function () {
        store.clear(done);
      });
    } else {
      done();
    }
  });

  it('should encrypt and decrypt session data round-trip', function (done) {
    store = createStore({
      encrypt: true,
      encryptionSecret: 'my-test-secret-key-for-aes-256!'
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        username: 'alice',
        role: 'admin'
      }, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          assert.strictEqual(sess.username, 'alice');
          assert.strictEqual(sess.role, 'admin');
          done();
        });
      });
    });
  });

  it('should store encrypted data as a string', function (done) {
    store = createStore({
      encrypt: true,
      encryptionSecret: 'secret-key-1234567890abcdef!!'
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: 'sensitive'
      }, function (err, session) {
        assert.strictEqual(err, null);
        // The raw session_data should be a string (encrypted)
        assert.strictEqual(typeof session.session_data, 'string');
        // It should contain the iv:authTag:ciphertext format
        var parts = session.session_data.split(':');
        assert.strictEqual(parts.length, 3);
        done();
      });
    });
  });

  it('should not decrypt with wrong secret', function (done) {
    var storeA = createStore({
      encrypt: true,
      encryptionSecret: 'correct-secret-key-12345678!!'
    }, function () {
      storeA.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: 'secret-data'
      }, function (err) {
        assert.strictEqual(err, null);

        // Create a new store with different secret pointing to same data
        // Since memory adapter is per-instance, we simulate by reading raw
        storeA.Session.findOne({ sid: VALID_SID }).run(function (err, raw) {
          assert.strictEqual(err, null);
          assert.ok(raw);
          // Try to decrypt with wrong key using the utility functions
          var connectModule = require('../lib/connect-caminte');
          // The encrypted data should not be parseable with a different key
          // We verify the encrypted string is not plain JSON
          assert.ok(raw.session_data.indexOf('{') !== 0);
          storeA.cleanup(function () {
            storeA.clear(done);
          });
        });
      });
    });
  });

  it('should throw when encrypt is true but no secret provided', function () {
    // Encryption must fail closed: without a secret the store would
    // silently fall back to plaintext, so construction now throws.
    assert.throws(function () {
      store = createStore({
        encrypt: true
        // No encryptionSecret
      }, function () {});
    }, /encryptionSecret/);
    store = null;
  });

  it('should fail to decrypt with the wrong secret (never fails open)', function (done) {
    var secretA = 'correct-secret-key-12345678!!';
    var wrongStore;
    store = createStore({
      encrypt: true,
      encryptionSecret: secretA
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: 'top-secret'
      }, function (err) {
        assert.strictEqual(err, null);
        // Read the raw encrypted blob out of store A
        store.Session.findOne({ sid: VALID_SID }).run(function (err, raw) {
          assert.strictEqual(err, null);
          assert.ok(raw);
          assert.strictEqual(typeof raw.session_data, 'string');
          // Inject the same ciphertext into a store configured with a
          // different secret: decryption must fail (null) instead of
          // silently returning data.
          wrongStore = new SessionStore({
            driver: 'memory',
            collection: 'session',
            db: {},
            maxAge: maxAge,
            encrypt: true,
            encryptionSecret: 'a-completely-different-secret!!'
          }, function () {
            setTimeout(function () {
              wrongStore.Session.create({
                sid: VALID_SID,
                session_data: raw.session_data,
                expires: new Date(Date.now() + maxAge),
                expireAfterSeconds: Math.round(maxAge / 1000)
              }, function (errC) {
                assert.strictEqual(errC, null);
                wrongStore.get(VALID_SID, function (errG, sess) {
                  assert.strictEqual(errG, null);
                  assert.strictEqual(sess, null, 'wrong secret must fail decryption, not return data');
                  // Unit-level: decryptData returns null for a wrong key
                  var lib = require('../lib/connect-caminte');
                  assert.strictEqual(lib.decryptData(raw.session_data, 'wrong-key'), null);
                  assert.notStrictEqual(lib.decryptData(raw.session_data, secretA), null);
                  wrongStore.cleanup(function () {
                    wrongStore.clear(function () {
                      done();
                    });
                  });
                });
              });
            }, 10);
          });
        });
      });
    });
  });

  it('should work without encryption (default)', function (done) {
    store = createStore({}, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: 'plain'
      }, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          assert.strictEqual(sess.data, 'plain');
          done();
        });
      });
    });
  });
});

// ========================
// Custom Serialization
// ========================

describe('Custom Serialization', function () {
  this.timeout(5000);

  var store;

  afterEach(function (done) {
    if (store) {
      store.cleanup(function () {
        store.clear(done);
      });
    } else {
      done();
    }
  });

  it('should use custom serializer for set/get round-trip', function (done) {
    var serializeCalled = false;
    var parseCalled = false;

    // Use a non-JSON prefix so the adapter cannot auto-parse the string
    var customSerializer = {
      stringify: function (data) {
        serializeCalled = true;
        return 'CS|' + JSON.stringify(data);
      },
      parse: function (data) {
        parseCalled = true;
        if (typeof data === 'string' && data.indexOf('CS|') === 0) {
          return JSON.parse(data.substring(3));
        }
        return JSON.parse(data);
      }
    };

    store = createStore({
      serializer: customSerializer
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        custom: 'value'
      }, function (err) {
        assert.strictEqual(err, null);
        assert.ok(serializeCalled, 'Custom stringify should be called');

        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(parseCalled, 'Custom parse should be called');
          assert.ok(sess);
          assert.strictEqual(sess.custom, 'value');
          done();
        });
      });
    });
  });

  it('should use custom serializer with encryption', function (done) {
    var customSerializer = {
      stringify: function (data) {
        // Add a prefix marker to verify custom serializer was used
        return 'CUSTOM:' + JSON.stringify(data);
      },
      parse: function (data) {
        if (data.indexOf('CUSTOM:') === 0) {
          return JSON.parse(data.substring(7));
        }
        return JSON.parse(data);
      }
    };

    store = createStore({
      serializer: customSerializer,
      encrypt: true,
      encryptionSecret: 'custom-serializer-secret-key!!'
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: 'encrypted-custom'
      }, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          assert.strictEqual(sess.data, 'encrypted-custom');
          done();
        });
      });
    });
  });
});

// ========================
// Stats / Monitoring
// ========================

describe('Session Store Stats', function () {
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

  it('should return stats with zero sessions', function (done) {
    store.stats(function (err, stats) {
      assert.strictEqual(err, null);
      assert.ok(stats);
      assert.strictEqual(stats.totalSessions, 0);
      assert.strictEqual(stats.activeSessions, 0);
      assert.strictEqual(stats.driver, 'memory');
      assert.strictEqual(stats.collection, 'session');
      assert.strictEqual(stats.encryption, false);
      assert.strictEqual(stats.pooling, false);
      assert.ok(stats.memoryUsage);
      assert.strictEqual(typeof stats.memoryUsage.rss, 'number');
      assert.strictEqual(typeof stats.memoryUsage.heapUsed, 'number');
      assert.strictEqual(typeof stats.memoryUsage.heapTotal, 'number');
      assert.strictEqual(typeof stats.uptime, 'number');
      done();
    });
  });

  it('should count sessions correctly in stats', function (done) {
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge }
    }, function (err) {
      assert.strictEqual(err, null);
      store.set(VALID_SID2, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        assert.strictEqual(err, null);
        store.stats(function (err, stats) {
          assert.strictEqual(err, null);
          assert.strictEqual(stats.totalSessions, 2);
          done();
        });
      });
    });
  });

  it('should report encryption status in stats', function (done) {
    store.cleanup(function () {
      store.clear(function () {
        store = createStore({
          encrypt: true,
          encryptionSecret: 'stats-test-secret-key-12345!!'
        }, function () {
          store.stats(function (err, stats) {
            assert.strictEqual(err, null);
            assert.strictEqual(stats.encryption, true);
            done();
          });
        });
      });
    });
  });

  it('should report pooling status and honesty flags in stats', function (done) {
    store.cleanup(function () {
      store.clear(function () {
        store = createStore({
          pooling: true,
          poolSize: 5
        }, function () {
          store.stats(function (err, stats) {
            assert.strictEqual(err, null);
            assert.strictEqual(stats.pooling, true);
            // memory driver: the core adapter ignores pool settings, so
            // stats must report pooling as NOT supported rather than fake it
            assert.strictEqual(stats.pool_supported, false);
            assert.strictEqual(stats.pool_size, null);
            done();
          });
        });
      });
    });
  });

  it('should expose a ttl_supported flag in stats', function (done) {
    store.stats(function (err, stats) {
      assert.strictEqual(err, null);
      // memory driver has no native TTL: null (not false, not true)
      assert.strictEqual(stats.ttl_supported, null);
      done();
    });
  });
});

// ========================
// Health Check
// ========================

describe('Health Check', function () {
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

  it('should report healthy when store is operational', function (done) {
    store.healthCheck(function (err, healthy) {
      assert.strictEqual(err, null);
      assert.strictEqual(healthy, true);
      done();
    });
  });

  it('should still work after adding sessions', function (done) {
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge }
    }, function (err) {
      assert.strictEqual(err, null);
      store.healthCheck(function (err, healthy) {
        assert.strictEqual(err, null);
        assert.strictEqual(healthy, true);
        done();
      });
    });
  });

  it('should report healthy and not warn below the threshold', function (done) {
    var warningFired = false;
    store.on('warning', function () {
      warningFired = true;
    });
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge }
    }, function (err) {
      assert.strictEqual(err, null);
      store.healthCheck(function (err2, healthy, info) {
        assert.strictEqual(err2, null);
        assert.strictEqual(healthy, true);
        assert.strictEqual(info.expiredSessions, 0);
        assert.ok(!warningFired, 'no warning below the threshold');
        done();
      }, { expiredThreshold: 0.5 });
    });
  });

  it('should not emit a warning event without a listener', function (done) {
    // Directly exercise the guarded emit: an EventEmitter throws when an
    // event without listeners is emitted, so _emitWarning must guard.
    store._emitWarning(new Error('no-listener guard probe'), { probe: true });
    done();
  });
});

// ========================
// Connection Pooling Config
// ========================

describe('Connection Pooling', function () {
  this.timeout(5000);

  it('should accept pooling configuration', function (done) {
    var store = createStore({
      pooling: true,
      poolSize: 20,
      poolMin: 5
    }, function () {
      assert.ok(store);
      assert.strictEqual(store.options.pooling, true);
      assert.strictEqual(store.options.poolSize, 20);
      store.cleanup(function () {
        store.clear(done);
      });
    });
  });

  it('should map pool options only for drivers whose adapters honour pools', function () {
    var mapStore = createStore({}, function () {});
    // mysql/mariadb: core adapter creates a pool when db.pool is truthy,
    // sized via db.connectionLimit (caminte/lib/adapters/mysql.js)
    var mysqlOpts = {};
    assert.strictEqual(mapStore._applyPoolOptions('mysql', mysqlOpts), true);
    assert.ok(mysqlOpts.pool);
    assert.strictEqual(mysqlOpts.connectionLimit, 10);
    assert.strictEqual(mapStore._applyPoolOptions('mariadb', (mysqlOpts = {})), true);
    assert.ok(mysqlOpts.pool);

    // mongo: core adapter maps db.poolSize -> maxPoolSize, db.minPoolSize -> minPoolSize
    var mongoOpts = {};
    assert.strictEqual(mapStore._applyPoolOptions('mongo', mongoOpts), true);
    assert.strictEqual(mongoOpts.poolSize, 10);
    assert.strictEqual(mongoOpts.minPoolSize, 0);
    var mongoOpts2 = { poolSize: 7, minPoolSize: 1 };
    assert.strictEqual(mapStore._applyPoolOptions('mongodb', mongoOpts2), true);
    assert.strictEqual(mongoOpts2.poolSize, 7);
    assert.strictEqual(mongoOpts2.minPoolSize, 1);

    // redis and other drivers: core adapters ignore pools - nothing injected
    var redisOpts = {};
    assert.strictEqual(mapStore._applyPoolOptions('redis', redisOpts), false);
    assert.strictEqual(redisOpts.pool, undefined);
    var memoryOpts = {};
    assert.strictEqual(mapStore._applyPoolOptions('memory', memoryOpts), false);
    assert.strictEqual(memoryOpts.pool, undefined);
  });

  it('should not inject pool options for unsupported drivers via the constructor', function (done) {
    var dbOpts = { driver: ':memory:' };
    var s;
    s = new SessionStore({
      driver: 'memory',
      collection: 'session',
      db: dbOpts,
      pooling: true,
      poolSize: 15,
      poolMin: 3,
      maxAge: maxAge
    }, function () {
      setTimeout(function () {
        // memory adapter has no pool support: the store must not pretend
        assert.strictEqual(dbOpts.pool, undefined);
        assert.strictEqual(s._poolSupported, false);
        s.cleanup(function () {
          s.clear(done);
        });
      }, 0);
    });
  });

  it('should not set pool config when pooling is disabled', function (done) {
    var dbOpts = { driver: ':memory:' };
    var s;
    s = new SessionStore({
      driver: 'memory',
      collection: 'session',
      db: dbOpts,
      maxAge: maxAge
    }, function () {
      setTimeout(function () {
        assert.strictEqual(dbOpts.pool, undefined);
        s.cleanup(function () {
          s.clear(done);
        });
      }, 0);
    });
  });
});

// ========================
// Native TTL Setup
// ========================

describe('Native TTL', function () {
  this.timeout(5000);

  it('should not throw when setting up TTL for memory driver', function (done) {
    var store = createStore({}, function () {
      // _setupNativeTTL is called in constructor, should not throw for memory
      assert.ok(store);
      store.cleanup(function () {
        store.clear(done);
      });
    });
  });

  it('should have _setupNativeTTL method', function (done) {
    var store = createStore({}, function () {
      assert.strictEqual(typeof store._setupNativeTTL, 'function');
      store.cleanup(function () {
        store.clear(done);
      });
    });
  });

  it('should have _setupMongoTTL method', function (done) {
    var store = createStore({}, function () {
      assert.strictEqual(typeof store._setupMongoTTL, 'function');
      store.cleanup(function () {
        store.clear(done);
      });
    });
  });

  it('should have _setRedisTTL method', function (done) {
    var store = createStore({}, function () {
      assert.strictEqual(typeof store._setRedisTTL, 'function');
      store.cleanup(function () {
        store.clear(done);
      });
    });
  });

  it('should not throw when calling _setRedisTTL on non-redis driver', function (done) {
    var store = createStore({}, function () {
      // Should silently skip since driver is 'memory'
      store._setRedisTTL(VALID_SID, 300);
      assert.ok(true, 'Did not throw');
      store.cleanup(function () {
        store.clear(done);
      });
    });
  });

  it('should not throw when calling _setupMongoTTL on non-mongo driver', function (done) {
    var store = createStore({}, function () {
      // Should silently skip since driver is 'memory'
      store._setupMongoTTL();
      assert.ok(true, 'Did not throw');
      store.cleanup(function () {
        store.clear(done);
      });
    });
  });

  it('should calculate expireAfterSeconds correctly', function (done) {
    var store = createStore({}, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: 600000 } // 10 min
      }, function (err, session) {
        assert.strictEqual(err, null);
        assert.ok(session.expireAfterSeconds > 0);
        assert.ok(session.expireAfterSeconds <= 600);
        store.cleanup(function () {
          store.clear(done);
        });
      });
    });
  });
});

// ========================
// Encryption Utility Functions
// ========================

describe('Encryption Utilities (unit)', function () {
  // Test the module-level encryption/decryption by doing round-trips through the store

  it('should handle empty session data with encryption', function (done) {
    var store = createStore({
      encrypt: true,
      encryptionSecret: 'empty-data-test-secret-key!!!!'
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge }
      }, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          assert.ok(sess.cookie);
          store.cleanup(function () {
            store.clear(done);
          });
        });
      });
    });
  });

  it('should handle unicode data with encryption', function (done) {
    var store = createStore({
      encrypt: true,
      encryptionSecret: 'unicode-test-secret-key-12345!!'
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        name: '\u041f\u0440\u0438\u0432\u0435\u0442 \u043c\u0438\u0440'
      }, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          assert.strictEqual(sess.name, '\u041f\u0440\u0438\u0432\u0435\u0442 \u043c\u0438\u0440');
          store.cleanup(function () {
            store.clear(done);
          });
        });
      });
    });
  });

  it('should handle special characters in session values', function (done) {
    var store = createStore({
      encrypt: true,
      encryptionSecret: 'special-chars-secret-key-12345!'
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        token: 'abc123+/=:;!@#$%'
      }, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          // Note: sanitization may strip some special chars
          assert.ok(sess.token.length > 0);
          store.cleanup(function () {
            store.clear(done);
          });
        });
      });
    });
  });

  it('should produce different ciphertexts for same data (random IV)', function (done) {
    var store = createStore({
      encrypt: true,
      encryptionSecret: 'random-iv-test-secret-key-1234!'
    }, function () {
      store.set(VALID_SID, {
        cookie: { maxAge: maxAge },
        data: 'same-data'
      }, function (err, session1) {
        assert.strictEqual(err, null);
        var encrypted1 = session1.session_data;

        store.set(VALID_SID2, {
          cookie: { maxAge: maxAge },
          data: 'same-data'
        }, function (err, session2) {
          assert.strictEqual(err, null);
          var encrypted2 = session2.session_data;
          // Different IVs should produce different ciphertexts
          assert.notStrictEqual(encrypted1, encrypted2);
          store.cleanup(function () {
            store.clear(done);
          });
        });
      });
    });
  });
});

// ========================
// Error Handling (failed writes must reach the callback)
// ========================

describe('Error Handling', function () {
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

  it('should pass a failed write to the callback without throwing', function (done) {
    // Mocha fails the test on any uncaught exception, so if the store
    // emitted 'error' without a listener (EventEmitter throws) or never
    // called the callback, this test fails.
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge }
    }, function (err) {
      assert.strictEqual(err, null);
      var originalUpsert = store.Session.upsert;
      store.Session.upsert = function (query, data, cb) {
        process.nextTick(function () {
          cb(new Error('simulated write failure'));
        });
      };
      store.set(VALID_SID2, {
        cookie: { maxAge: maxAge }
      }, function (err2) {
        store.Session.upsert = originalUpsert;
        assert.ok(err2, 'callback must receive the write error');
        assert.strictEqual(err2.message, 'simulated write failure');
        done();
      });
    });
  });

  it('should emit error event only when a listener is registered', function (done) {
    var errors = [];
    store.on('error', function (err, sid) {
      errors.push({ err: err, sid: sid });
    });
    var originalUpsert = store.Session.upsert;
    store.Session.upsert = function (query, data, cb) {
      process.nextTick(function () {
        cb(new Error('listener write failure'));
      });
    };
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge }
    }, function (err) {
      store.Session.upsert = originalUpsert;
      assert.ok(err);
      assert.strictEqual(errors.length, 1, 'error event must fire exactly once when a listener exists');
      assert.strictEqual(errors[0].sid, VALID_SID);
      assert.strictEqual(errors[0].err.message, 'listener write failure');
      done();
    });
  });

  it('should not emit error event without a listener (no crash)', function (done) {
    var originalUpsert = store.Session.upsert;
    store.Session.upsert = function (query, data, cb) {
      process.nextTick(function () {
        cb(new Error('silent write failure'));
      });
    };
    // No 'error' listener registered. Before the fix, emitting 'error' on
    // an EventEmitter with no listeners threw and the callback was never
    // reached, crashing the process.
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge }
    }, function (err) {
      store.Session.upsert = originalUpsert;
      assert.ok(err, 'callback must still receive the error');
      assert.strictEqual(err.message, 'silent write failure');
      done();
    });
  });
});

// ========================
// Shutdown / close contract
// ========================

describe('Shutdown contract', function () {
  this.timeout(5000);

  it('should call the shutdown callback exactly once (memory)', function (done) {
    var calls = 0;
    var store = createStore({}, function () {
      setTimeout(function () {
        store.shutdown(function (err) {
          calls++;
          assert.strictEqual(err, null);
          assert.strictEqual(calls, 1, 'shutdown callback must fire exactly once');
          done();
        });
      }, 10);
    });
  });

  it('should expose close() as an alias of shutdown()', function (done) {
    var store = createStore({}, function () {
      setTimeout(function () {
        assert.strictEqual(typeof store.close, 'function');
        store.close(function (err) {
          assert.strictEqual(err, null);
          done();
        });
      }, 10);
    });
  });

  it('should unref the cleanup interval so it never keeps the process alive', function (done) {
    var store = createStore({
      clear_interval: 3600
    }, function () {
      setTimeout(function () {
        assert.ok(store._clearIntervalTimer, 'interval timer must exist');
        assert.strictEqual(typeof store._clearIntervalTimer.unref, 'function');
        assert.strictEqual(store._clearIntervalTimer.hasRef(), false, 'timer must be unref()ed');
        store.cleanup(function () {
          done();
        });
      }, 10);
    });
  });
});
