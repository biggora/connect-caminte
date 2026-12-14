/**
 * Session Model Definition
 *
 * @package     connect-caminte
 * @version     0.0.4
 * @license     MIT License
 * @author      Alexey Gordeyev IK <aleksej@gordejev.lv>
 */

'use strict';

/**
 * Define Session Model
 * @param {Object} schema - CaminteJS schema instance
 * @param {Object} options - Configuration options
 * @param {string} [options.collection='session'] - Collection/table name
 * @returns {Object} Session model
 */
module.exports = function(schema, options = {}) {
  const collection = options.collection || 'session';

  // Use String type when encryption or custom serializer is configured,
  // since the data will be stored as a serialized/encrypted string.
  // Otherwise use JSON type for native object storage.
  const dataType = (options.encrypt || options.serializer) ? String : schema.JSON;

  const Session = schema.define(collection, {
    sid: { type: String, index: true, unique: true },
    session_data: { type: dataType },
    expires: { type: Date, index: true },
    expireAfterSeconds: { type: Number, index: true },
    ip: { type: String, default: 'localhost' },
    loggedIn: { type: Number, index: true, default: 0 },
    user: { type: String, index: true, default: 'guest' }
  });

  return Session;
};
