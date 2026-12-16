/**
 * Type definitions for connect-caminte
 *
 * Cross-database session store for Express.js using CaminteJS ORM
 */

import { Store } from 'express-session';

/**
 * Database connection options
 */
interface DatabaseOptions {
  /** Database host */
  host?: string;
  /** Database port */
  port?: number | string;
  /** Database name */
  database?: string;
  /** Database username */
  username?: string;
  /** Database password */
  password?: string;
  /** Additional connection options */
  [key: string]: any;
}

/**
 * Custom serializer with stringify/parse methods (default: JSON)
 */
interface SessionSerializer {
  /** Serialize a session object to a string */
  stringify(value: any): string;
  /** Deserialize a string back to a session object */
  parse(text: string): any;
}

/**
 * CaminteStore configuration options
 */
interface CaminteStoreOptions {
  /** Database driver name (default: 'memory') */
  driver?: string;
  /** Session collection/table name (default: 'session') */
  collection?: string;
  /** Database connection options */
  db?: DatabaseOptions;
  /** Session max age in milliseconds (default: 14 days) */
  maxAge?: number;
  /** Automatic cleanup interval in seconds (0 = disabled, default) */
  clear_interval?: number;
  /** Custom serializer with stringify/parse methods (default: JSON) */
  serializer?: SessionSerializer;
  /** Enable AES-256-GCM encryption for session data at rest (default: false) */
  encrypt?: boolean;
  /** Encryption secret key. Required when encrypt is true; the store refuses to start without it */
  encryptionSecret?: string;
  /** Enable connection pooling management for drivers that support it (mysql/mariadb, mongo) */
  pooling?: boolean;
  /** Maximum pool connections (honoured by mysql/mariadb via connectionLimit and mongo via poolSize) */
  poolSize?: number;
  /** Minimum pool connections (honoured by the mongo driver via minPoolSize) */
  poolMin?: number;
}

/**
 * On-demand statistics snapshot returned by stats().
 * This is a point-in-time snapshot, not continuous monitoring.
 */
interface StoreStats {
  /** Total number of stored sessions */
  totalSessions: number;
  /** Number of sessions past their expires timestamp */
  expiredSessions: number;
  /** totalSessions - expiredSessions */
  activeSessions: number;
  /** Configured driver name */
  driver: string;
  /** Configured collection/table name */
  collection: string;
  /** Whether encryption is enabled */
  encryption: boolean;
  /** Whether pooling was requested */
  pooling: boolean;
  /** Whether the driver's core adapter actually honours pool settings */
  pool_supported?: boolean;
  /** Configured pool size when supported, otherwise null */
  pool_size?: number | null;
  /**
   * Native TTL support status:
   * - redis: true when the server supports HEXPIRE (Redis >= 7.4)
   * - mongo/mongodb/mongoose: true once the TTL index has been created
   * - other drivers: null (no native TTL)
   */
  ttl_supported?: boolean | null;
  /** Process memory usage snapshot */
  memoryUsage: {
    rss: number;
    heapUsed: number;
    heapTotal: number;
  };
  /** Process uptime in seconds */
  uptime: number;
}

/**
 * Options for healthCheck()
 */
interface HealthCheckOptions {
  /**
   * Ratio (0..1) of expired sessions above which healthCheck reports
   * unhealthy and emits a 'warning' event (default: 0.5)
   */
  expiredThreshold?: number;
}

/**
 * Monitoring details returned by healthCheck()
 */
interface HealthCheckInfo {
  /** Error message when the connectivity probe failed */
  error?: string;
  /** Total number of stored sessions */
  totalSessions?: number;
  /** Number of expired sessions */
  expiredSessions?: number;
  /** expiredSessions / totalSessions (0 when the store is empty) */
  expiredRatio?: number;
  /** Threshold applied for this check */
  expiredThreshold?: number;
  /** Configured driver name */
  driver?: string;
}

/**
 * Session store event types
 */
interface CaminteStoreEvents {
  /** Emitted when a new session is created */
  create: (sid: string, session: any) => void;
  /** Emitted when an existing session is updated */
  update: (sid: string, session: any) => void;
  /** Emitted when a session is destroyed */
  destroy: (sid: string) => void;
  /** Emitted when a session expiration is extended */
  touch: (sid: string, newExpires: Date) => void;
  /** Emitted when an error occurs (only when at least one listener is registered) */
  error: (err: Error, sid?: string) => void;
  /** Emitted by healthCheck() when the expired-session ratio exceeds the threshold */
  warning: (err: Error, info?: HealthCheckInfo) => void;
}

/**
 * CaminteStore class - Express session store using CaminteJS ORM
 */
declare class CaminteStore extends Store {
  /** Store options */
  options: CaminteStoreOptions;

  /**
   * Create a new CaminteStore instance
   * @param options - Store configuration
   * @param callback - Called synchronously with the session model; not a database readiness signal
   * @throws When encrypt is true and encryptionSecret is missing
   */
  constructor(options?: CaminteStoreOptions, callback?: (session: any) => void);

  /**
   * Register a listener for session store events.
   * Store lifecycle events ('connect', 'disconnect', ...) are forwarded
   * to the express-session Store EventEmitter.
   * @param event - Event name
   * @param listener - Event handler
   */
  on<K extends keyof CaminteStoreEvents>(event: K, listener: CaminteStoreEvents[K]): this;
  on(event: string | symbol, listener: (...args: any[]) => void): this;

  /**
   * Remove a listener for session store events
   * @param event - Event name
   * @param listener - Event handler
   */
  off<K extends keyof CaminteStoreEvents>(event: K, listener: CaminteStoreEvents[K]): this;
  off(event: string | symbol, listener: (...args: any[]) => void): this;

  /**
   * Get a session by ID
   * @param sid - Session ID
   * @param callback - Called with (err, session)
   */
  get(sid: string, callback: (err: Error | null, session?: any) => void): void;

  /**
   * Save a session
   * @param sid - Session ID
   * @param session - Session data
   * @param callback - Called when complete
   */
  set(sid: string, session: any, callback?: (err?: Error) => void): void;

  /**
   * Destroy a session
   * @param sid - Session ID
   * @param callback - Called when complete
   */
  destroy(sid: string, callback?: (err?: Error) => void): void;

  /**
   * Destroy a session (alias for destroy)
   * @param sid - Session ID
   * @param callback - Called when complete
   */
  destroySession(sid: string, callback?: (err?: Error) => void): void;

  /**
   * Touch a session to extend its expiration
   * @param sid - Session ID
   * @param session - Session data
   * @param callback - Called when complete
   */
  touch(sid: string, session: any, callback?: (err?: Error, success?: boolean) => void): void;

  /**
   * Get the number of active sessions
   * @param callback - Called with (err, count)
   */
  length(callback: (err: Error | null, count?: number) => void): void;

  /**
   * Clear all sessions
   * @param callback - Called when complete
   */
  clear(callback?: (err?: Error | null) => void): void;

  /**
   * Get all sessions
   * @param callback - Called with (err, sessions)
   */
  all(callback: (err: Error | null, sessions?: any[]) => void): void;

  /**
   * Cleanup timers and intervals
   * @param callback - Called when cleanup is complete
   */
  cleanup(callback?: () => void): void;

  /**
   * Shutdown the store and release all resources (closes the database
   * connection); the callback always fires exactly once
   * @param callback - Called when shutdown is complete
   */
  shutdown(callback?: (err?: Error | null) => void): void;

  /**
   * Alias for shutdown()
   * @param callback - Called when shutdown is complete
   */
  close(callback?: (err?: Error | null) => void): void;

  /**
   * Get an on-demand snapshot of session store statistics
   * @param callback - Called with (err, stats)
   */
  stats(callback: (err: Error | null, stats?: StoreStats) => void): void;

  /**
   * Check store health (connectivity + expired-session ratio) and emit a
   * 'warning' event when the ratio exceeds the threshold
   * @param callback - Called with (err, healthy, info)
   * @param options - Threshold configuration
   */
  healthCheck(
    callback: (err: Error | null, healthy: boolean, info?: HealthCheckInfo) => void,
    options?: HealthCheckOptions
  ): void;
}

/**
 * Factory function that creates the CaminteStore class
 * @param connect - Express session module
 * @returns CaminteStore class constructor
 */
declare function connectCaminte(connect: any): typeof CaminteStore;

declare namespace connectCaminte {
  export {
    DatabaseOptions,
    SessionSerializer,
    CaminteStoreOptions,
    StoreStats,
    HealthCheckOptions,
    HealthCheckInfo,
    CaminteStoreEvents,
    CaminteStore
  };
}

export = connectCaminte;
