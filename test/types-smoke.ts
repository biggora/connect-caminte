/**
 * TypeScript smoke test for connect-caminte type definitions.
 *
 * This file is NEVER executed by mocha (the test globs only match
 * *.test.js); it exists solely so `npm run check:types` proves the
 * public typings compile under --strict.
 */
import expressSession = require('express-session');
import connectCaminte = require('../');

const SessionStore = connectCaminte(expressSession);

const store = new SessionStore({
  driver: 'memory',
  collection: 'session',
  db: { host: '127.0.0.1', port: 16380, database: 'cc_test' },
  maxAge: 60000,
  clear_interval: 60,
  encrypt: true,
  // Secrets must come from the environment, never be hardcoded:
  encryptionSecret: process.env.CONNECT_CAMINTE_SECRET || 'placeholder-from-env-only',
  serializer: {
    stringify: (value: object) => JSON.stringify(value),
    parse: (text: string) => JSON.parse(text)
  },
  pooling: true,
  poolSize: 10,
  poolMin: 2
}, (session: any) => {
  void session;
});

store.on('create', (sid, session) => {
  const id: string = sid;
  void id; void session;
});
store.on('update', (sid, session) => { void sid; void session; });
store.on('destroy', (sid) => { void sid; });
store.on('touch', (sid, newExpires) => {
  const d: Date = newExpires;
  void sid; void d;
});
store.on('error', (err, sid) => {
  const msg: string = err.message;
  void msg; void sid;
});
store.on('warning', (err, info) => {
  const ratio: number | undefined = info && info.expiredRatio;
  void err.message; void ratio;
});

const sid = 'sid-0123456789abcdef';

store.set(sid, { cookie: { maxAge: 60000 }, user: { username: 'alice' } }, (err?: Error) => {
  void err;
});
store.get(sid, (err: Error | null, session?: any) => {
  const username: string | undefined = session && session.user && session.user.username;
  void err; void username;
});
store.touch(sid, {}, (err?: Error, success?: boolean) => { void err; void success; });
store.destroy(sid, (err?: Error) => { void err; });
store.destroySession(sid, (err?: Error) => { void err; });
store.length((err: Error | null, count?: number) => {
  const n: number | undefined = count;
  void err; void n;
});
store.all((err: Error | null, sessions?: any[]) => {
  const list: any[] | undefined = sessions;
  void err; void list;
});
store.stats((err: Error | null, stats?: connectCaminte.StoreStats) => {
  if (stats) {
    const total: number = stats.totalSessions;
    const driver: string = stats.driver;
    const poolOk: boolean | undefined = stats.pool_supported;
    const poolSize: number | null | undefined = stats.pool_size;
    const ttlOk: boolean | null | undefined = stats.ttl_supported;
    const rss: number = stats.memoryUsage.rss;
    void total; void driver; void poolOk; void poolSize; void ttlOk; void rss;
  }
  void err;
});
store.healthCheck((err: Error | null, healthy: boolean, info?: connectCaminte.HealthCheckInfo) => {
  void err; void healthy;
  const ratio: number | undefined = info && info.expiredRatio;
  void ratio;
}, { expiredThreshold: 0.3 });
store.cleanup(() => {});
store.shutdown((err?: Error | null) => { void err; });
store.close((err?: Error | null) => { void err; });

// Construction must throw when encrypt=true without a secret
try {
  new SessionStore({ encrypt: true });
} catch (err) {
  const message: string = (err as Error).message;
  void message;
}

void store;
