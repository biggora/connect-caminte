/**
 * Integration Test Suite: Redis- and MongoDB-backed stores
 *
 * Runs against the real servers:
 *   Redis  on 127.0.0.1:6379
 *   MongoDB on 127.0.0.1:27017 (database: cc_test)
 * The ports can be moved with CC_REDIS_PORT and CC_MONGO_PORT.
 *
 * House rules:
 *  - only touch keys/collections created by this suite (collection name
 *    cc_test_sessions; no FLUSHALL / FLUSHDB / dropDatabase)
 *  - every test skips visibly (this.skip()) when its server is not
 *    reachable, so CI without Docker still passes.
 */
'use strict';

var assert = require('assert');
var net = require('net');
var ExpressSession = require('express-session');
var SessionStore = require('../../lib/connect-caminte')(ExpressSession);

var REDIS_PORT = parseInt(process.env.CC_REDIS_PORT || '6379', 10);
var MONGO_PORT = parseInt(process.env.CC_MONGO_PORT || '27017', 10);
var MONGO_DB = 'cc_test';
var COLLECTION = 'cc_test_sessions';
var maxAge = 300000;

var VALID_SID = 'abcdef1234567890abcdef1234567890';
var VALID_SID2 = 'bbcdef1234567890abcdef1234567890';

function portReachable(port, timeout, cb) {
  var socket = net.connect({ host: '127.0.0.1', port: port });
  var finished = false;
  var finish = function (ok) {
    if (finished) {return;}
    finished = true;
    socket.destroy();
    cb(ok);
  };
  socket.setTimeout(timeout || 2000);
  socket.once('connect', function () { finish(true); });
  socket.once('timeout', function () { finish(false); });
  socket.once('error', function () { finish(false); });
}

function makeStore(driver, dbOpts, extra) {
  var opts = Object.assign({
    driver: driver,
    collection: COLLECTION,
    db: dbOpts,
    maxAge: maxAge
  }, extra || {});
  var store;
  // The constructor callback fires synchronously; defer so `store` is set.
  store = new SessionStore(opts, function () {
    setTimeout(function () {}, 0);
  });
  return store;
}

/**
 * Poll `fn` until it calls back with a truthy value or attempts run out.
 */
function pollUntil(fn, attempts, interval, cb) {
  var i = 0;
  function next() {
    i++;
    fn(function (result) {
      // The final callback receives the result directly (never inside a
      // promise chain, so assertion failures surface as test failures).
      if (result) {return cb(result);}
      if (i >= attempts) {return cb(null);}
      setTimeout(next, interval);
    });
  }
  next();
}

// ========================
// Redis-backed store
// ========================

describe('Redis store integration', function () {
  this.timeout(20000);
  var store;
  var raw;

  before(function (done) {
    portReachable(REDIS_PORT, 2000, function (ok) {
      if (!ok) {
        console.warn('  [skip] Redis not reachable on 127.0.0.1:' + REDIS_PORT);
        return done();
      }
      store = makeStore('redis', { host: '127.0.0.1', port: REDIS_PORT });
      setTimeout(function () {
        // probe with a real command; skip when the server is broken
        raw = store._getRawRedisClient();
        raw.ping().then(function () {
          done();
        }).catch(function (err) {
          console.warn('  [skip] Redis PING failed: ' + err.message);
          done();
        });
      }, 300);
    });
  });

  beforeEach(function (done) {
    if (!raw) {return this.skip();}
    done();
  });

  afterEach(function (done) {
    if (!store) {return done();}
    store.clear(function () {
      done();
    });
  });

  after(function (done) {
    if (!store) {return done();}
    store.shutdown(function () {
      done();
    });
  });

  it('set/get round-trip', function (done) {
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge },
      'csrf-secret': 'abc:123',
      user: { username: 'alice' }
    }, function (err) {
      assert.strictEqual(err, null);
      store.get(VALID_SID, function (err, sess) {
        assert.strictEqual(err, null);
        assert.ok(sess, 'session must be returned');
        assert.strictEqual(sess['csrf-secret'], 'abc:123');
        assert.strictEqual(sess.user.username, 'alice');
        done();
      });
    });
  });

  it('touch extends expiry', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      store.touch(VALID_SID, {}, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          done();
        });
      });
    });
  });

  it('destroy removes the session', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      store.destroy(VALID_SID, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.strictEqual(sess, null);
          done();
        });
      });
    });
  });

  it('length and clear', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      store.set(VALID_SID2, { cookie: { maxAge: maxAge } }, function (err) {
        assert.strictEqual(err, null);
        store.length(function (err, count) {
          assert.strictEqual(err, null);
          assert.strictEqual(count, 2);
          store.clear(function () {
            store.length(function (err, count) {
              assert.strictEqual(err, null);
              assert.strictEqual(count, 0);
              done();
            });
          });
        });
      });
    });
  });

  it('cleanup then shutdown call their callbacks', function (done) {
    var s2 = makeStore('redis', { host: '127.0.0.1', port: REDIS_PORT });
    setTimeout(function () {
      s2.cleanup(function () {
        var done1 = false;
        s2.shutdown(function (err) {
          assert.ok(!done1, 'shutdown callback must fire exactly once');
          done1 = true;
          assert.strictEqual(err, null);
          // The raw redis v4 client must actually be closed
          assert.strictEqual(s2._schema.client.isReady, false);
          done();
        });
      });
    }, 300);
  });

  it('stats reports ttl_supported=true on Redis >= 7.4', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      pollUntil(function (cb) {
        store.stats(function (err, stats) {
          if (err) {return cb(false);}
          cb(stats.ttl_supported === true);
        });
      }, 10, 500, function () {
        store.stats(function (err, stats) {
          assert.strictEqual(err, null);
          assert.strictEqual(stats.ttl_supported, true,
            'Redis 7.4+ must report native TTL support');
          done();
        });
      });
    });
  });

  it('native per-field TTL is applied to the session hash (HEXPIRE)', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      // Find the adapter's real storage key: hash <collection>:<recordId>
      store.Session.findOne({ sid: VALID_SID }).run(function (err, rec) {
        assert.strictEqual(err, null);
        assert.ok(rec && rec.id, 'record must exist with a numeric id');
        var key = COLLECTION + ':' + rec.id;

        pollUntil(function (cb) {
          raw.sendCommand(['HTTL', key, 'FIELDS', '1', 'sid']).then(function (reply) {
            cb(Array.isArray(reply) && reply[0] > 0);
          }).catch(function () {
            cb(false);
          });
        }, 10, 500, function () {
          raw.sendCommand(['HTTL', key, 'FIELDS', '1', 'sid']).then(function (httl) {
            assert.ok(Array.isArray(httl) && httl[0] > 0,
              'HTTL must show a positive remaining TTL on the session hash field, got ' + JSON.stringify(httl));
            return raw.sendCommand(['HPEXPIRETIME', key, 'FIELDS', '1', 'sid']);
          }).then(function (hpe) {
            assert.ok(Array.isArray(hpe) && hpe[0] > 0,
              'HPEXPIRETIME must show a positive absolute expiry, got ' + JSON.stringify(hpe));
            // The session itself must still be readable
            store.get(VALID_SID, function (err, sess) {
              assert.strictEqual(err, null);
              assert.ok(sess, 'session must still be returned after TTL is applied');
              done();
            });
          }).catch(done);
        });
      });
    });
  });

  it('adapter index sets are left untouched by the per-field TTL', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      raw.sendCommand(['TTL', 's:' + COLLECTION]).then(function (ttl) {
        // The whole-key TTL on index sets must stay -1 (no expiry)
        assert.strictEqual(Number(ttl), -1,
          'index sets must not receive a key-level TTL');
        done();
      }).catch(done);
    });
  });
});

// ========================
// MongoDB-backed store
// ========================

describe('MongoDB store integration', function () {
  this.timeout(20000);
  var store;
  var adapterOk = false;

  before(function (done) {
    portReachable(MONGO_PORT, 2000, function (ok) {
      if (!ok) {
        console.warn('  [skip] MongoDB not reachable on 127.0.0.1:' + MONGO_PORT);
        return done();
      }
      store = makeStore('mongo', { host: '127.0.0.1', port: MONGO_PORT, database: MONGO_DB });
      setTimeout(function () {
        // probe with a real command; skip when the server is broken
        store.length(function (err) {
          if (err) {
            console.warn('  [skip] MongoDB ping failed: ' + err.message);
          } else {
            adapterOk = true;
          }
          done();
        });
      }, 500);
    });
  });

  beforeEach(function (done) {
    if (!adapterOk) {return this.skip();}
    done();
  });

  afterEach(function (done) {
    if (!store || !adapterOk) {return done();}
    store.clear(function () {
      done();
    });
  });

  after(function (done) {
    if (!store) {return done();}
    store.shutdown(function () {
      done();
    });
  });

  it('set/get round-trip', function (done) {
    store.set(VALID_SID, {
      cookie: { maxAge: maxAge },
      'csrf-secret': 'abc:123',
      user: { username: 'bob' }
    }, function (err) {
      assert.strictEqual(err, null);
      store.get(VALID_SID, function (err, sess) {
        assert.strictEqual(err, null);
        assert.ok(sess, 'session must be returned');
        assert.strictEqual(sess['csrf-secret'], 'abc:123');
        assert.strictEqual(sess.user.username, 'bob');
        done();
      });
    });
  });

  it('touch extends expiry', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      store.touch(VALID_SID, {}, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.ok(sess);
          done();
        });
      });
    });
  });

  it('destroy removes the session', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      store.destroy(VALID_SID, function (err) {
        assert.strictEqual(err, null);
        store.get(VALID_SID, function (err, sess) {
          assert.strictEqual(err, null);
          assert.strictEqual(sess, null);
          done();
        });
      });
    });
  });

  it('length and clear', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      store.set(VALID_SID2, { cookie: { maxAge: maxAge } }, function (err) {
        assert.strictEqual(err, null);
        store.length(function (err, count) {
          assert.strictEqual(err, null);
          assert.strictEqual(count, 2);
          store.clear(function () {
            store.length(function (err, count) {
              assert.strictEqual(err, null);
              assert.strictEqual(count, 0);
              done();
            });
          });
        });
      });
    });
  });

  it('cleanup then shutdown call their callbacks', function (done) {
    var s2 = makeStore('mongo', { host: '127.0.0.1', port: MONGO_PORT, database: MONGO_DB });
    setTimeout(function () {
      s2.cleanup(function () {
        var done1 = false;
        s2.shutdown(function (err) {
          assert.ok(!done1, 'shutdown callback must fire exactly once');
          done1 = true;
          assert.strictEqual(err, null);
          done();
        });
      });
    }, 500);
  });

  it('healthCheck emits a warning and reports unhealthy above the expired threshold', function (done) {
    var warningFired = false;
    var warningInfo = null;
    store.on('warning', function (err, info) {
      warningFired = true;
      warningInfo = info;
    });
    // One active + one already-expired session = 50% expired ratio
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      store.set('expired_threshold_mongo_123456', {
        cookie: { _expires: new Date(Date.now() - 60000).toISOString() }
      }, function (err) {
        assert.strictEqual(err, null);
        store.healthCheck(function (err2, healthy, info) {
          assert.strictEqual(err2, null);
          assert.strictEqual(healthy, false);
          assert.ok(info, 'healthCheck should return monitoring info');
          assert.strictEqual(info.expiredSessions, 1);
          assert.strictEqual(info.totalSessions, 2);
          assert.ok(info.expiredRatio > 0.4);
          assert.ok(warningFired, 'warning event must fire above the threshold');
          assert.strictEqual(warningInfo.expiredSessions, 1);
          store.off('warning', function () {});
          done();
        }, { expiredThreshold: 0.1 });
      });
    });
  });

  it('TTL index exists on the sessions collection with expireAfterSeconds', function (done) {
    store.set(VALID_SID, { cookie: { maxAge: maxAge } }, function (err) {
      assert.strictEqual(err, null);
      var adapter = store._schema.adapter;
      assert.ok(adapter && adapter.db, 'mongo adapter must expose its db after connect');
      var coll = adapter.db.collection(COLLECTION);
      pollUntil(function (cb) {
        coll.listIndexes().toArray().then(function (indexes) {
          var found = indexes.some(function (idx) {
            return idx.key && idx.key.expires === 1 && typeof idx.expireAfterSeconds === 'number';
          });
          cb(found);
        }).catch(function () {
          cb(false);
        });
      }, 20, 500, function (found) {
        assert.ok(found, 'TTL index on expires must exist in collection ' + COLLECTION);
        coll.listIndexes().toArray().then(function (indexes) {
          var ttlIndex = indexes.filter(function (idx) {
            return idx.key && idx.key.expires === 1;
          })[0];
          assert.ok(ttlIndex, 'expires index must exist');
          assert.strictEqual(ttlIndex.expireAfterSeconds, 0);
          done();
        }).catch(done);
      });
    });
  });

  it('stats reports ttl_supported=true once the TTL index is ready', function (done) {
    pollUntil(function (cb) {
      store.stats(function (err, stats) {
        if (err) {return cb(false);}
        cb(stats.ttl_supported === true);
      });
    }, 20, 500, function (found) {
      assert.ok(found, 'mongo stats must report ttl_supported=true after index creation');
      done();
    });
  });

  it('pooling options are mapped honestly for the mongo driver', function (done) {
    var s2 = makeStore('mongo', { host: '127.0.0.1', port: MONGO_PORT, database: MONGO_DB }, {
      pooling: true,
      poolSize: 5,
      poolMin: 1
    });
    setTimeout(function () {
      assert.strictEqual(s2.options.db.poolSize, 5, 'db.poolSize must be set for the mongo driver');
      assert.strictEqual(s2.options.db.minPoolSize, 1, 'db.minPoolSize must be set for the mongo driver');
      assert.strictEqual(s2._poolSupported, true);
      s2.stats(function (err, stats) {
        assert.strictEqual(err, null);
        assert.strictEqual(stats.pool_supported, true);
        assert.strictEqual(stats.pool_size, 5);
        s2.shutdown(function () {
          done();
        });
      });
    }, 500);
  });
});
