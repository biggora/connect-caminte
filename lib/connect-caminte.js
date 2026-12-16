/**
 * Caminte sessions store
 *
 * @package     connect-caminte
 * @version     0.0.4
 * @license     MIT License
 * @author      Alexey Gordeyev IK <aleksej@gordejev.lv>
 */

'use strict';

const pkg = require('../package.json');
const crypto = require('crypto');
const caminte = require('caminte');
const EventEmitter = require('events').EventEmitter;
const sessionModel = require('./session');

/**
 * Library version.
 */
exports.version = pkg.version;

/**
 * Keys that must never be stored because they enable
 * prototype pollution when deserialized.
 */
const UNSAFE_KEYS = {
  __proto__: true,
  constructor: true,
  prototype: true
};

/**
 * Maximum length allowed for string session values.
 */
const MAX_STRING_LENGTH = 10000;

/**
 * Script tag pattern stripped from string session values.
 */
const SCRIPT_TAG_RE = /<script[^>]*>[\s\S]*?<\/script>/gi;

/**
 * Redis servers must be at least 7.4 for HEXPIRE/HPEXPIRE (per-field expiry).
 */
const REDIS_TTL_MIN_VERSION = { major: 7, minor: 4 };

/**
 * Drivers whose core caminte adapters honour native TTL features.
 */
const MONGO_DRIVER_NAMES = ['mongo', 'mongodb', 'mongoose'];
const MYSQL_DRIVER_NAMES = ['mysql', 'mariadb'];

/**
 * Session lifecycle events handled by the store's internal emitter.
 * Everything else (e.g. express-session's 'connect'/'disconnect') is
 * delegated to the Store's own EventEmitter.
 */
const STORE_EVENTS = ['create', 'update', 'destroy', 'touch', 'error', 'warning'];

/**
 * Validate session ID format and length
 * @param {string} sid - Session ID to validate
 * @returns {boolean} - True if valid
 */
function isValidSessionId(sid) {
  if (!sid || typeof sid !== 'string') {
    return false;
  }
  // Session IDs should be alphanumeric, hyphens, or underscores
  // Typical length is between 16 and 128 characters
  if (!/^[a-zA-Z0-9_-]+$/.test(sid)) {
    return false;
  }
  if (sid.length < 16 || sid.length > 128) {
    return false;
  }
  return true;
}

/**
 * Strip script tags and cap the length of a string leaf value.
 * @param {string} value - String value to sanitize
 * @returns {string} - Sanitized string
 */
function sanitizeString(value) {
  var str = value.length > MAX_STRING_LENGTH ? value.substring(0, MAX_STRING_LENGTH) : value;
  return str.replace(SCRIPT_TAG_RE, '');
}

/**
 * Sanitize a single session value. Only string leaves are modified
 * (script tags stripped, length capped); every other type - Date,
 * Buffer, Map, arrays, class instances - is passed through unchanged
 * so that session data survives storage intact.
 * @param {*} value - Value to sanitize
 * @returns {*} - Sanitized value
 */
function sanitizeSessionValue(value) {
  if (value === null || value === undefined) {
    return value;
  }
  var type = typeof value;
  if (type === 'string') {
    return sanitizeString(value);
  }
  if (type !== 'object') {
    // number, boolean, function, symbol, bigint - pass through
    return value;
  }
  // Non-plain objects keep their type and contents untouched:
  // Date, Buffer, Map, Set, RegExp, class instances (e.g. session Cookie)
  if (value instanceof Date || Buffer.isBuffer(value) || !(value instanceof Object)) {
    return value;
  }
  if (Array.isArray(value)) {
    // Preserve arrays in full; sanitize only their string leaves
    var out = new Array(value.length);
    for (var i = 0; i < value.length; i++) {
      out[i] = sanitizeSessionValue(value[i]);
    }
    return out;
  }
  var proto = Object.getPrototypeOf(value);
  var isPlain = proto === Object.prototype || proto === null;
  if (!isPlain) {
    return value;
  }
  return sanitizeSessionData(value);
}

/**
 * Sanitize session data to prevent injection attacks.
 * Non-destructive: keeps all legitimate keys (including ones with
 * '-' or ':'), keeps Date/Buffer/Map/array values intact, and only
 * rejects the prototype-pollution keys (__proto__, constructor,
 * prototype).
 * @param {*} data - Session data to sanitize
 * @returns {Object} - Sanitized session data
 */
function sanitizeSessionData(data) {
  if (data === null || data === undefined) {
    return {};
  }
  if (typeof data !== 'object') {
    return data;
  }

  const sanitized = {};
  for (const key in data) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) {
      continue;
    }
    // Reject keys that could pollute prototypes when deserialized
    if (UNSAFE_KEYS[key]) {
      continue;
    }
    sanitized[key] = sanitizeSessionValue(data[key]);
  }

  return sanitized;
}

/**
 * Encrypt data using AES-256-GCM.
 * @param {string} plaintext - Data to encrypt
 * @param {string} secret - Encryption key (must be 32 bytes or will be hashed to 32 bytes)
 * @returns {string} - Encrypted data as base64 string (iv:authTag:ciphertext)
 */
function encryptData(plaintext, secret) {
  var key = crypto.createHash('sha256').update(secret).digest();
  var iv = crypto.randomBytes(12);
  var cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  var encrypted = cipher.update(plaintext, 'utf8', 'base64');
  encrypted += cipher.final('base64');
  var authTag = cipher.getAuthTag().toString('base64');
  return iv.toString('base64') + ':' + authTag + ':' + encrypted;
}

/**
 * Decrypt data using AES-256-GCM.
 * @param {string} ciphertext - Encrypted data (iv:authTag:ciphertext)
 * @param {string} secret - Encryption key
 * @returns {string|null} - Decrypted data or null on failure
 */
function decryptData(ciphertext, secret) {
  try {
    var parts = ciphertext.split(':');
    if (parts.length !== 3) {return null;}
    var key = crypto.createHash('sha256').update(secret).digest();
    var iv = Buffer.from(parts[0], 'base64');
    var authTag = Buffer.from(parts[1], 'base64');
    var encrypted = parts[2];
    var decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    var decrypted = decipher.update(encrypted, 'base64', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    return null;
  }
}

/**
 * Serialize session data using the configured serializer.
 * @param {Object} data - Session data object
 * @param {Object} options - Store options
 * @returns {string} - Serialized data
 */
function serializeSession(data, options) {
  var serializer = (options && options.serializer) || JSON;
  var serialized = serializer.stringify(data);
  if (options && options.encrypt && options.encryptionSecret) {
    serialized = encryptData(serialized, options.encryptionSecret);
  }
  return serialized;
}

/**
 * Deserialize session data using the configured serializer.
 * @param {string} data - Serialized session data
 * @param {Object} options - Store options
 * @returns {Object|null} - Deserialized data or null on failure
 */
function deserializeSession(data, options) {
  try {
    var raw = data;
    if (options && options.encrypt && options.encryptionSecret) {
      raw = decryptData(data, options.encryptionSecret);
      if (raw === null) {return null;}
    }
    var serializer = (options && options.serializer) || JSON;
    return serializer.parse(raw);
  } catch (err) {
    return null;
  }
}

/**
 * CaminteStore factory
 *
 * @param {Object} connect - Express/Connect session module
 * @returns {Class} CaminteStore class
 * @api public
 */
module.exports = function(connect) {
  const Store = connect.Store || connect.session.Store;

  /**
   * CaminteStore - Session store using CaminteJS ORM
   * @extends Store
   */
  class CaminteStore extends Store {
    /**
     * Initialize CaminteStore with the given options.
     * Calls callback synchronously with the session model.
     *
     * @param {Object} options - Configuration options
     * @param {string} [options.driver='memory'] - Database driver name
     * @param {string} [options.collection='session'] - Collection/table name
     * @param {Object} [options.db={}] - Database connection options
     * @param {number} [options.maxAge] - Session max age in milliseconds
     * @param {number} [options.clear_interval=0] - Cleanup interval in seconds
     * @param {Object} [options.serializer] - Custom serializer with stringify/parse methods (default: JSON)
     * @param {boolean} [options.encrypt=false] - Enable AES-256-GCM encryption for session data
     * @param {string} [options.encryptionSecret] - Encryption secret key (required when encrypt=true)
     * @param {boolean} [options.pooling=false] - Enable connection pooling management
     * @param {number} [options.poolSize=10] - Maximum pool connections (honoured by mysql/mariadb and mongo drivers)
     * @param {number} [options.poolMin=2] - Minimum pool connections (honoured by the mongo driver)
     * @param {Function} [callback] - Called with the session model
     */
    constructor(options = {}, callback) {
      super(options);

      this.Session = {};
      this.options = {
        driver: 'memory',
        collection: 'session',
        ...options
      };

      // Encryption must fail closed: refuse to start with plaintext storage
      if (options.encrypt && !options.encryptionSecret) {
        throw new Error('CaminteStore: encrypt=true requires a non-empty encryptionSecret option');
      }

      // Store interval timer reference for cleanup
      this._clearIntervalTimer = null;
      this._cleanupTimer = null;
      this._schema = null;
      this._sqliteReady = null;
      this._sqliteInitialized = false;
      this._sqliteShutdown = null;
      this._redisTtlSupported = null;
      this._redisTtlVersion = null;
      this._mongoTtlReady = null;
      this._poolSupported = false;
      this._poolConfigured = false;

      // Set up event emitter first so lifecycle events can be emitted safely
      this._emitter = new EventEmitter();

      // Configure connection pooling only for drivers whose core adapters
      // actually honour pool settings; do not fake it for the others.
      if (options.pooling && options.db) {
        this._poolSupported = this._applyPoolOptions(
          String(this.options.driver || '').toLowerCase(),
          options.db,
          options.poolSize,
          options.poolMin
        );
        this._poolConfigured = this._poolSupported;
      }

      try {
        const Schema = caminte.Schema;
        const schema = new Schema(this.options.driver, options.db);
        this.Session = sessionModel(schema, options);
        this._schema = schema;

        if (typeof schema.autoupdate === 'function') {
          if (schema.adapter && schema.adapter.name === 'sqlite3') {
            this._sqliteReady = new Promise((resolve, reject) => {
              schema.autoupdate((err) => {
                if (err) {return reject(err);}
                this._sqliteInitialized = true;
                resolve();
              });
            });
            this._sqliteReady.catch(err => console.error('Session store autoupdate error:', err));
          } else {
            schema.autoupdate((err) => {
              if (err) {
                console.error('Session store autoupdate error:', err);
              }
            });
          }
        }

        // Set up native TTL for supported databases
        this._setupNativeTTL();
      } catch (err) {
        console.error('CaminteStore initialization error:', err);
        if (callback) {
          callback(null);
        }
        return;
      }

      // Set up automatic session cleanup
      if (options.clear_interval > 0) {
        this._clearIntervalTimer = setInterval(() => {
          if (this._sqliteReady && !this._sqliteInitialized) {return;}
          this.Session.remove({
            where: {
              expires: { lt: new Date() }
            }
          }, (err) => {
            if (err) {
              console.error('Clear sessions error:', err);
            }
          });
        }, options.clear_interval * 1000);
        // The cleanup timer must never keep the process alive on its own
        if (typeof this._clearIntervalTimer.unref === 'function') {
          this._clearIntervalTimer.unref();
        }
      }

      if (callback) {
        callback(this.Session);
      }
    }

    /**
     * SQLite opens its connection before autoupdate finishes creating tables.
     * Defer store queries until DDL completes, forwarding initialization errors.
     * @private
     */
    _deferSqlite(callback, operation) {
      if (!this._sqliteReady || this._sqliteInitialized) {return false;}
      this._sqliteReady.then(operation, err => {
        if (callback) {callback(err);}
      });
      return true;
    }

    /**
     * Map generic pooling options onto the connection options that the
     * core caminte adapters actually understand, for drivers that support
     * pooling. Returns true when the driver honours the pool settings.
     *
     * - mysql/mariadb: `db.pool` truthy makes the core adapter create a
     *   connection pool sized by `db.connectionLimit` (see
     *   caminte/lib/adapters/mysql.js).
     * - mongo/mongodb/mongoose: the core adapter maps `db.poolSize` to the
     *   driver's maxPoolSize and `db.minPoolSize` to minPoolSize.
     *
     * All other core adapters ignore pool settings entirely, so nothing is
     * injected for them and the store reports pooling as unsupported.
     *
     * @param {string} driverName - Lowercase driver name
     * @param {Object} dbOptions - Database connection options (mutated)
     * @param {number} [poolSize] - Requested max pool size (options.poolSize)
     * @param {number} [poolMin] - Requested min pool size (options.poolMin)
     * @returns {boolean} - True when the driver supports pooling
     * @private
     */
    _applyPoolOptions(driverName, dbOptions, poolSize, poolMin) {
      if (!dbOptions) {
        return false;
      }
      if (MYSQL_DRIVER_NAMES.indexOf(driverName) !== -1) {
        dbOptions.pool = dbOptions.pool || true;
        dbOptions.connectionLimit = poolSize || dbOptions.connectionLimit || 10;
        return true;
      }
      if (MONGO_DRIVER_NAMES.indexOf(driverName) !== -1) {
        dbOptions.poolSize = poolSize || dbOptions.poolSize || 10;
        dbOptions.minPoolSize = poolMin || dbOptions.minPoolSize || 0;
        return true;
      }
      return false;
    }

    /**
     * Register a listener for session store events.
     * Events: 'create', 'update', 'destroy', 'touch', 'error', 'warning'
     * Any other event name (e.g. express-session's 'connect'/'disconnect')
     * is forwarded to the Store's own EventEmitter.
     * @param {string} event - Event name
     * @param {Function} listener - Event handler
     * @returns {CaminteStore} - This store instance
     */
    on(event, listener) {
      if (this._emitter && STORE_EVENTS.indexOf(event) !== -1) {
        this._emitter.on(event, listener);
      } else {
        super.on(event, listener);
      }
      return this;
    }

    /**
     * Remove a listener for session store events.
     * @param {string} event - Event name
     * @param {Function} listener - Event handler
     * @returns {CaminteStore} - This store instance
     */
    off(event, listener) {
      if (this._emitter && STORE_EVENTS.indexOf(event) !== -1) {
        this._emitter.removeListener(event, listener);
      } else {
        super.off(event, listener);
      }
      return this;
    }

    /**
     * Safely emit an error: always report through the callback as well.
     * 'error' is only emitted when at least one listener is registered,
     * otherwise EventEmitter would throw and crash the process.
     * @param {Error} err - Error to emit
     * @param {string} [sid] - Related session ID
     * @private
     */
    _emitError(err, sid) {
      if (this._emitter && this._emitter.listenerCount('error') > 0) {
        this._emitter.emit('error', err, sid);
      }
    }

    /**
     * Safely emit a monitoring warning: only when a listener is registered.
     * @param {Error} err - Warning error object
     * @param {Object} [info] - Extra context
     * @private
     */
    _emitWarning(err, info) {
      if (this._emitter && this._emitter.listenerCount('warning') > 0) {
        this._emitter.emit('warning', err, info);
      }
    }

    /**
     * Cleanup method for proper shutdown and memory leak prevention.
     * Call this before shutting down your application.
     * @param {Function} [callback] - Called when cleanup is complete
     */
    cleanup(callback) {
      // Clear the expiration check interval
      if (this._clearIntervalTimer) {
        clearInterval(this._clearIntervalTimer);
        this._clearIntervalTimer = null;
      }

      // Clear any pending cleanup timers
      if (this._cleanupTimer) {
        clearTimeout(this._cleanupTimer);
        this._cleanupTimer = null;
      }

      if (callback) {
        callback();
      }
    }

    /**
     * Shutdown the session store and release all resources.
     * This should be called when shutting down the application.
     *
     * Prefers schema.disconnect() (promise-capable in the core ORM) and
     * additionally awaits the raw driver client close promise, because
     * redis v4 client.quit() and mongodb v6 client.close() ignore
     * node-style callbacks.
     *
     * @param {Function} [callback] - Called when shutdown is complete
     */
    shutdown(callback) {
      var self = this;
      var finished = false;
      var done = function(err) {
        if (finished) {
          return;
        }
        finished = true;
        if (callback) {
          callback(err || null);
        }
      };

      self.cleanup(function() {
        var tasks = [];
        var schema = self._schema;

        if (self._sqliteReady) {
          if (!self._sqliteShutdown) {
            // The core SQLite disconnect does not await close's callback.
            // Close the native handle once, after any pending DDL has settled.
            self._sqliteShutdown = self._sqliteReady.catch(function() {}).then(function() {
              return new Promise(function(resolve, reject) {
                schema.client.close(function(err) {
                  if (err) {return reject(err);}
                  schema.connected = false;
                  resolve();
                });
              });
            });
          }
          self._sqliteShutdown.then(function() {done(null);}, done);
          return;
        }

        // Prefer schema.disconnect() - it is promise-capable in the core ORM
        if (schema && typeof schema.disconnect === 'function') {
          try {
            var p = schema.disconnect();
            if (p && typeof p.then === 'function') {
              tasks.push(p.catch(function() {}));
            }
          } catch (err) {
            // Fall through to direct client close below
          }
        }

        // Close the raw driver client directly and await its promise
        // (redis v4 quit() and mongodb v6 close() ignore callbacks)
        var client = schema && schema.client;
        if (client) {
          if (typeof client.quit === 'function') {
            tasks.push(Promise.resolve().then(function() {
              return client.quit();
            }).catch(function() {}));
          } else if (typeof client.close === 'function') {
            tasks.push(Promise.resolve(client.close()).catch(function() {}));
          } else if (typeof client.end === 'function') {
            tasks.push(new Promise(function(resolve) {
              try {
                client.end(function() {
                  resolve();
                });
              } catch (e) {
                resolve();
              }
            }));
          }
        }

        if (!tasks.length) {
          return done(null);
        }

        // Guard: the callback must always fire, even if a driver hangs
        var guard = setTimeout(function() {
          done(null);
        }, 3000);
        if (typeof guard.unref === 'function') {
          guard.unref();
        }

        Promise.all(tasks).then(function() {
          clearTimeout(guard);
          done(null);
        }).catch(function(err) {
          clearTimeout(guard);
          done(err);
        });
      });
    }

    /**
     * Alias for shutdown().
     * @param {Function} [callback] - Called when shutdown is complete
     */
    close(callback) {
      return this.shutdown(callback);
    }

    /**
     * Touch a session to extend its expiration time.
     * Useful for keeping sessions alive during user activity.
     *
     * Only the expiry fields are written back. Re-saving the whole loaded
     * record would make the core ORM re-stringify the JSON-typed
     * session_data (YesSQL adapters), producing a double-encoded blob that
     * breaks the next get() when express-session touches on every request.
     *
     * @param {string} sid - Session ID
     * @param {Object} session - Session object
     * @param {Function} [callback] - Called when complete
     */
    touch(sid, session, callback) {
      // Validate session ID format and length
      if (!isValidSessionId(sid)) {
        if (callback) {callback(new Error('Invalid session ID format'));}
        return;
      }

      if (this._deferSqlite(callback, () => this.touch(sid, session, callback))) {return;}

      const today = new Date();
      const sessLifeTime = this.options.maxAge || (1000 * 60 * 60 * 24 * 14);
      const newExpires = new Date(today.getTime() + sessLifeTime);
      const updates = {
        expires: newExpires,
        expireAfterSeconds: Math.round(sessLifeTime / 1000)
      };

      this.Session.findOne({ sid }).run((err, foundSession) => {
        if (err) {
          if (callback) {callback(err);}
          return;
        }
        if (!foundSession) {
          if (callback) {callback(new Error('Session not found'));}
          return;
        }
        this.Session.upsert({ sid }, updates, (saveErr) => {
          if (!saveErr && this._emitter) {
            this._emitter.emit('touch', sid, newExpires);
          }
          if (callback) {callback(saveErr, !saveErr);}
        });
      });
    }

    /**
     * Attempt to fetch session by the given sid.
     * @param {string} sid - Session ID
     * @param {Function} callback - Called with (err, session)
     */
    get(sid, callback) {
      // Validate session ID format and length
      if (!isValidSessionId(sid)) {
        if (callback) {callback(new Error('Invalid session ID format'));}
        return;
      }

      if (this._deferSqlite(callback, () => this.get(sid, callback))) {return;}

      this.Session.findOne({
        sid,
        expires: { gte: new Date() }
      }).run((err, foundSession) => {
        if (err) {
          if (callback) {callback(err);}
          return;
        }

        if (foundSession && foundSession.session_data) {
          let sess;
          if (typeof foundSession.session_data === 'string') {
            // Use custom deserializer if configured
            sess = deserializeSession(foundSession.session_data, this.options);
            if (sess === null) {
              // Deserialization failed - session data is corrupted
              console.error('Session data parse error for sid ' + sid);
              this.destroySession(sid, () => {});
              if (callback) {callback(null, null);}
              return;
            }
          } else {
            sess = foundSession.session_data;
          }
          if (callback) {callback(null, sess);}
        } else {
          if (callback) {callback(null, null);}
        }
      });
    }

    /**
     * Commit the given sess object associated with the given sid.
     * @param {string} sid - Session ID
     * @param {Object} session - Session object to store
     * @param {Function} [callback] - Called when complete
     */
    set(sid, session, callback) {
      // Validate session ID format and length
      if (!isValidSessionId(sid)) {
        if (callback) {callback(new Error('Invalid session ID format'));}
        return;
      }

      if (this._deferSqlite(callback, () => this.set(sid, session, callback))) {return;}

      try {
        const today = new Date();

        // Sanitize session data before storage to prevent injection
        const sanitizedSession = sanitizeSessionData(session);

        // Serialize session data if encryption or custom serializer is configured
        const sessionData = (this.options.encrypt || this.options.serializer)
          ? serializeSession(sanitizedSession, this.options)
          : sanitizedSession;

        const newSession = {
          sid,
          session_data: sessionData
        };

        // Calculate expiration
        if (sanitizedSession && sanitizedSession.cookie) {
          if (sanitizedSession.cookie._expires) {
            newSession.expires = new Date(sanitizedSession.cookie._expires);
          } else {
            const sessLifeTime = this.options.maxAge || (1000 * 60 * 60 * 24 * 14);
            newSession.expires = new Date(today.getTime() + sessLifeTime);
          }
        }

        const expireMs = new Date(newSession.expires).getTime();
        const currentMs = today.getTime();
        newSession.expireAfterSeconds = Math.round((expireMs - currentMs) / 1000);

        // Detect logged in state
        let loggedIn = 0;
        if (sanitizedSession.passport) {
          loggedIn = sanitizedSession.passport.user ? 1 : 0;
        } else if (sanitizedSession.auth) {
          loggedIn = 1;
        } else if (sanitizedSession.loggedIn || sanitizedSession.logedIn) {
          loggedIn = sanitizedSession.loggedIn || sanitizedSession.logedIn;
        }
        newSession.loggedIn = loggedIn || 0;

        // Sanitize username before storing
        let username = 'guest';
        if (sanitizedSession.user && typeof sanitizedSession.user === 'object' && sanitizedSession.user.username) {
          username = String(sanitizedSession.user.username).substring(0, 255).replace(/[^\w\s-]/gi, '');
        }
        newSession.user = username || 'guest';

        this.Session.upsert({ sid }, newSession, (err, csession) => {
          if (err) {
            // Always report through the callback; emit 'error' only when
            // somebody is listening (an EventEmitter throws on an
            // unhandled 'error' event, which would crash the process).
            this._emitError(err, sid);
            if (callback) {callback(err);}
            return;
          }
          if (this._emitter) {
            this._emitter.emit(csession && csession.isNewRecord && csession.isNewRecord() ? 'create' : 'update', sid, newSession);
          }
          // Set native TTL for Redis (per-field expiry on the session hash)
          this._setRedisTTL(sid, newSession.expireAfterSeconds, csession && csession.id);
          if (callback) {callback(null, csession);}
        });
      } catch (err) {
        if (callback) {callback(err);}
      }
    }

    /**
     * Destroy the session associated with the given sid.
     * @param {string} sid - Session ID
     * @param {Function} [callback] - Called when complete
     */
    destroySession(sid, callback) {
      // Validate session ID format and length
      if (!isValidSessionId(sid)) {
        if (callback) {callback(new Error('Invalid session ID format'));}
        return;
      }

      if (this._deferSqlite(callback, () => this.destroySession(sid, callback))) {return;}

      this.Session.findOne({ sid }).run((err, data) => {
        if (err) {
          if (callback) {callback(err);}
        } else if (data) {
          data.destroy((destroyErr) => {
            if (!destroyErr && this._emitter) {
              this._emitter.emit('destroy', sid);
            }
            if (callback) {callback(destroyErr);}
          });
        } else {
          if (callback) {callback(null);}
        }
      });
    }

    /**
     * Alias for destroySession - required by express-session
     * @param {string} sid - Session ID
     * @param {Function} [callback] - Called when complete
     */
    destroy(sid, callback) {
      return this.destroySession(sid, callback);
    }

    /**
     * Fetch number of sessions.
     * @param {Function} callback - Called with (err, count)
     */
    length(callback) {
      if (this._deferSqlite(callback, () => this.length(callback))) {return;}
      this.Session.count({}, (err, count) => {
        if (callback) {callback(err, err ? undefined : count);}
      });
    }

    /**
     * Clear all sessions.
     * @param {Function} [callback] - Called when complete
     */
    clear(callback) {
      if (this._deferSqlite(callback, () => this.clear(callback))) {return;}
      this.Session.destroyAll(() => {
        if (callback) {callback();}
      });
    }

    /**
     * Select all sessions.
     * @param {Function} callback - Called with (err, sessions)
     */
    all(callback) {
      if (this._deferSqlite(callback, () => this.all(callback))) {return;}
      this.Session.all({}, (err, sessions) => {
        if (callback) {callback(err, err ? undefined : sessions);}
      });
    }

    /**
     * Set up native TTL support for databases that support it.
     * MongoDB: creates a TTL index on the expires field once connected.
     * Redis: per-field expiry (HEXPIRE) is applied on every set() when the
     * server supports Redis >= 7.4.
     * @private
     */
    _setupNativeTTL() {
      var driver = String(this.options.driver || '').toLowerCase();
      if (MONGO_DRIVER_NAMES.indexOf(driver) !== -1) {
        var schema = this._schema;
        if (!schema) {return;}
        // The mongo adapter assigns its client asynchronously, so run the
        // index setup only once the schema emits 'connected'.
        if (schema.connected) {
          this._setupMongoTTL();
        } else if (typeof schema.once === 'function') {
          schema.once('connected', () => {
            this._setupMongoTTL();
          });
        }
      } else if (driver === 'redis') {
        // Pre-detect HEXPIRE support so stats() can report it
        this._detectRedisTtlSupport(function() {});
      }
    }

    /**
     * Create a MongoDB TTL index on the expires field.
     * MongoDB will automatically remove expired documents.
     *
     * The adapter assigns its client asynchronously, so this runs after
     * the schema emits 'connected' (or immediately when already connected)
     * and uses the promise-based driver API.
     * @private
     */
    _setupMongoTTL() {
      try {
        var schema = this._schema;
        if (!schema || !schema.adapter) {return;}
        var adapter = schema.adapter;
        var db = adapter.db || null;
        if (!db && adapter.client && typeof adapter.client.db === 'function') {
          db = adapter.client.db();
        }
        if (!db) {return;}

        var collectionName = this.options.collection || 'session';
        var collection = null;
        // Prefer the adapter's own collection helper when the model exists
        if (adapter._models && adapter._models[collectionName] && typeof adapter.collection === 'function') {
          collection = adapter.collection(collectionName);
        }
        if (!collection && typeof db.collection === 'function') {
          collection = db.collection(collectionName);
        }

        if (collection && typeof collection.createIndex === 'function') {
          var self = this;
          collection.createIndex({ expires: 1 }, { expireAfterSeconds: 0 })
            .then(function() {
              self._mongoTtlReady = true;
            })
            .catch(function(err) {
              // code 85 / IndexOptionsConflict: an index with different
              // options already exists - not fatal for the store
              if (!err || (err.code !== 85 && err.codeName !== 'IndexOptionsConflict')) {
                console.error('MongoDB TTL index error:', err && err.message);
              }
            });
        }
      } catch (err) {
        // Silently fail - timer-based cleanup is the fallback
      }
    }

    /**
     * Get the raw node-redis v4 client behind the core adapter wrapper.
     * The adapter wrapper's expire() has a callback-based signature that
     * does not fit the promise-based raw client, so the store talks to
     * the raw client directly (schema.client, assigned synchronously by
     * the redis adapter's initialize()).
     * @returns {Object|null} - Raw client or null when unavailable
     * @private
     */
    _getRawRedisClient() {
      if (String(this.options.driver || '').toLowerCase() !== 'redis') {
        return null;
      }
      var schema = this._schema;
      if (!schema) {return null;}
      var client = schema.client;
      if (client && typeof client.sendCommand === 'function') {
        return client;
      }
      // Fallback: the adapter wrapper exposes the raw client as _client
      if (schema.adapter && schema.adapter.client && schema.adapter.client._client &&
          typeof schema.adapter.client._client.sendCommand === 'function') {
        return schema.adapter.client._client;
      }
      return null;
    }

    /**
     * Detect whether the connected Redis server supports per-field expiry
     * (HEXPIRE/HPEXPIRE, Redis >= 7.4) by parsing `INFO server`.
     * Result is cached; servers older than 7.4 fall back silently.
     * @param {Function} callback - Called with (supported: boolean)
     * @private
     */
    _detectRedisTtlSupport(callback) {
      var self = this;
      if (typeof self._redisTtlSupported === 'boolean') {
        return callback(self._redisTtlSupported);
      }
      var client = self._getRawRedisClient();
      if (!client) {
        self._redisTtlSupported = false;
        return callback(false);
      }
      client.sendCommand(['INFO', 'server']).then(function(reply) {
        var version = null;
        var m = /redis_version:([\d.]+)/.exec(reply ? reply.toString() : '');
        if (m) {
          version = m[1];
        }
        var parts = version ? version.split('.') : [];
        var major = parseInt(parts[0], 10) || 0;
        var minor = parseInt(parts[1], 10) || 0;
        var supported = (major > REDIS_TTL_MIN_VERSION.major) ||
          (major === REDIS_TTL_MIN_VERSION.major && minor >= REDIS_TTL_MIN_VERSION.minor);
        self._redisTtlVersion = version;
        self._redisTtlSupported = supported;
        callback(supported);
      }).catch(function() {
        self._redisTtlSupported = false;
        callback(false);
      });
    }

    /**
     * Set Redis per-field expiry for the session hash.
     *
     * The core redis adapter stores each record as a hash named
     * `<collection>:<recordId>` (indexes live in separate sets such as
     * `s:<collection>` / `i:<collection>:<field>:<value>`). Applying
     * HEXPIRE to every field of the session hash makes the hash (and only
     * the hash) disappear once all fields expire, leaving the adapter's
     * index sets untouched.
     *
     * Requires Redis >= 7.4; older servers fall back silently.
     * @param {string} sid - Session ID
     * @param {number} ttlSeconds - TTL in seconds
     * @param {*} [recordId] - Numeric record id of the stored session
     * @private
     */
    _setRedisTTL(sid, ttlSeconds, recordId) {
      if (String(this.options.driver || '').toLowerCase() !== 'redis') {
        return;
      }
      if (!ttlSeconds || ttlSeconds <= 0 || recordId === undefined || recordId === null) {
        return;
      }
      var self = this;
      var client = this._getRawRedisClient();
      if (!client) {
        return;
      }
      var collection = this.options.collection || 'session';
      var key = collection + ':' + recordId;

      this._detectRedisTtlSupport(function(supported) {
        if (!supported) {
          return;
        }
        client.sendCommand(['HKEYS', key]).then(function(fields) {
          if (!fields || !fields.length) {
            return null;
          }
          var args = ['HEXPIRE', key, String(Math.round(ttlSeconds)), 'FIELDS', String(fields.length)];
          for (var i = 0; i < fields.length; i++) {
            args.push(typeof fields[i] === 'string' ? fields[i] : fields[i].toString());
          }
          return client.sendCommand(args);
        }).then(function() {
          // Per-field expiry applied
        }).catch(function(err) {
          // A server that reported a misleading version string falls back
          // to the timer-based cleanup instead of crashing.
          if (err && /unknown command/i.test(err.message || String(err))) {
            self._redisTtlSupported = false;
          }
        });
      });
    }

    /**
     * Get an on-demand snapshot of session store statistics.
     * Note: this is a point-in-time snapshot, not continuous monitoring;
     * use healthCheck() for threshold-based monitoring on demand.
     * Returns session counts, memory usage, and store configuration.
     * @param {Function} callback - Called with (err, stats)
     */
    stats(callback) {
      if (this._deferSqlite(callback, () => this.stats(callback))) {return;}
      var self = this;
      var memUsage = process.memoryUsage();
      self.Session.count({}, function(err, totalSessions) {
        if (err) {
          if (callback) {callback(err);}
          return;
        }
        self.Session.count({ expires: { lt: new Date() } }, function(err2, expiredSessions) {
          var expired = (!err2 && expiredSessions) ? expiredSessions : 0;
          var driver = String(self.options.driver || '').toLowerCase();
          var ttlSupported = null;
          if (driver === 'redis') {
            ttlSupported = self._redisTtlSupported;
          } else if (MONGO_DRIVER_NAMES.indexOf(driver) !== -1) {
            ttlSupported = self._mongoTtlReady;
          }
          var result = {
            totalSessions: totalSessions || 0,
            expiredSessions: expired,
            activeSessions: (totalSessions || 0) - expired,
            driver: self.options.driver,
            collection: self.options.collection || 'session',
            encryption: !!self.options.encrypt,
            pooling: !!self.options.pooling,
            pool_supported: self._poolSupported,
            pool_size: (self._poolSupported && self.options.poolSize) ? self.options.poolSize : null,
            ttl_supported: ttlSupported,
            memoryUsage: {
              rss: memUsage.rss,
              heapUsed: memUsage.heapUsed,
              heapTotal: memUsage.heapTotal
            },
            uptime: process.uptime()
          };
          if (callback) {callback(null, result);}
        });
      });
    }

    /**
     * Check connection health by performing count queries.
     * When the ratio of expired sessions exceeds the threshold
     * (default 0.5, configurable via options.expiredThreshold), the store
     * reports unhealthy and emits a 'warning' event (only if a listener
     * is registered).
     * @param {Function} callback - Called with (err, healthy, info)
     * @param {Object} [options] - { expiredThreshold: number (0..1) }
     */
    healthCheck(callback, options) {
      var self = this;
      var threshold = (options && typeof options.expiredThreshold === 'number')
        ? options.expiredThreshold
        : 0.5;
      var report = function(healthy, info) {
        if (callback) {callback(null, healthy, info);}
      };
      if (self._deferSqlite(err => report(false, {
        error: err.message || String(err), driver: self.options.driver
      }), () => self.healthCheck(callback, options))) {return;}
      try {
        self.Session.count({}, function(err, total) {
          if (err) {
            return report(false, { error: err.message || String(err), driver: self.options.driver });
          }
          self.Session.count({ expires: { lt: new Date() } }, function(err2, expired) {
            if (err2) {
              return report(false, {
                error: err2.message || String(err2),
                totalSessions: total || 0,
                driver: self.options.driver
              });
            }
            var totalSessions = total || 0;
            var expiredCount = expired || 0;
            var ratio = totalSessions > 0 ? expiredCount / totalSessions : 0;
            var info = {
              totalSessions: totalSessions,
              expiredSessions: expiredCount,
              expiredRatio: ratio,
              expiredThreshold: threshold,
              driver: self.options.driver
            };
            var healthy = true;
            if (ratio > threshold) {
              healthy = false;
              var warning = new Error(
                'Session store health warning: ' + expiredCount + ' of ' + totalSessions +
                ' sessions are expired (' + Math.round(ratio * 100) + '% exceeds threshold ' +
                Math.round(threshold * 100) + '%)'
              );
              warning.code = 'EXPIRED_SESSIONS_THRESHOLD';
              self._emitWarning(warning, info);
            }
            report(healthy, info);
          });
        });
      } catch (err) {
        report(false, { error: err.message || String(err), driver: self.options.driver });
      }
    }
  }

  return CaminteStore;
};

/**
 * Encryption helpers, exposed for testing and advanced use.
 */
module.exports.encryptData = encryptData;
module.exports.decryptData = decryptData;
