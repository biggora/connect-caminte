'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const session = require('express-session');
const { Schema } = require('caminte');
const Store = require('../../lib/connect-caminte')(session);
const base = fs.realpathSync(os.tmpdir());
const directory = fs.mkdtempSync(path.join(base, 'connect-sqlite-lifecycle-'));
const database = path.join(directory, 'sessions.sqlite');
const call = (target, method) => new Promise((resolve, reject) => {
    target[method](err => err ? reject(err) : resolve());
});

function store(callback) {
    return new Store({ driver: 'sqlite3', db: { database }, maxAge: 60000, clear_interval: 1 }, callback);
}

function request(server, cookie) {
    return new Promise((resolve, reject) => {
        const req = http.get({ host: '127.0.0.1', port: server.address().port, path: '/',
            agent: false, headers: cookie ? { cookie } : {} }, res => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        });
        req.setTimeout(5000, () => req.destroy(new Error('HTTP timeout')));
        req.on('error', reject);
    });
}

async function firstRequest(expressName) {
    // Hold actual DDL until a real request has entered store.set. No sleeps
    // or schema polling can accidentally hide the first-request race.
    const original = Schema.prototype.autoupdate;
    let release;
    let migrationDone;
    let migrated = false;
    const migration = new Promise(resolve => { migrationDone = resolve; });
    Schema.prototype.autoupdate = function (callback) {
        release = () => original.call(this, err => {
            migrated = true;
            callback(err);
            migrationDone();
        });
    };
    let callbackModel;
    const instance = store(Model => { callbackModel = Model; });
    assert.strictEqual(callbackModel, instance.Session, 'constructor callback stays synchronous');
    Schema.prototype.autoupdate = original;
    const schema = instance._schema;
    if (!schema.connected) { await new Promise(resolve => schema.once('connected', resolve)); }
    let entered;
    const pending = new Promise(resolve => { entered = resolve; });
    const set = instance.set;
    instance.set = function (...args) { const result = set.apply(this, args); entered(); return result; };
    const app = require(expressName)();
    app.use(session({ secret: 'sqlite-lifecycle-regression-test-secret', store: instance,
        resave: false, saveUninitialized: false, cookie: { maxAge: 60000 } }));
    app.get('/', (req, res) => {
        req.session.views = (req.session.views || 0) + 1;
        res.json({ views: req.session.views });
    });
    app.use((err, req, res, next) => res.headersSent ? next(err) : res.status(500).json({ error: err.message }));
    const server = await new Promise(resolve => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    try {
        const response = request(server);
        await pending;
        assert.equal(migrated, false);
        release();
        const first = await response;
        assert.equal(first.status, 200, first.body);
        assert.deepEqual(JSON.parse(first.body), { views: 1 });
        assert.equal(migrated, true);
        const cookie = first.headers['set-cookie'][0].split(';')[0];
        const second = await request(server, cookie);
        assert.equal(second.status, 200, second.body);
        assert.deepEqual(JSON.parse(second.body), { views: 2 });
    } finally {
        await migration;
        await call(server, 'close');
        // Separate from the public-shutdown case, so a failed readiness test
        // can still release its native database without reproducing double-close.
        instance.cleanup();
        await call(schema.client, 'close');
    }
}

async function shutdown() {
    const instance = store();
    const client = instance._schema.client;
    const close = client.close;
    let closes = 0;
    let closed = false;
    const errors = [];
    client.on('error', err => errors.push(err));
    client.close = function (callback) {
        closes++;
        return close.call(this, err => {
            if (!err) { closed = true; }
            if (callback) { callback(err); }
        });
    };
    let callbacks = 0;
    const stop = method => new Promise((resolve, reject) => {
        instance[method](err => {
            callbacks++;
            if (err) { reject(err); } else { resolve(); }
        });
    });
    await Promise.all([stop('shutdown'), stop('close'), stop('shutdown')]);
    assert.equal(closes, 1, 'concurrent shutdown/close must close SQLite once');
    assert.equal(closed, true, 'shutdown callback must await the native close callback');
    await stop('close');
    assert.equal(closes, 1, 'repeated close must not close an already closed handle');
    assert.equal(callbacks, 4);
    assert.equal(instance._clearIntervalTimer, null);
    assert.equal(instance._cleanupTimer, null);
    assert.equal(instance._schema.connected, false);
    await new Promise((resolve, reject) => client.get('SELECT 1', err =>
        err && err.code === 'SQLITE_MISUSE' ? resolve() : reject(new Error('Database still open'))));
    assert.deepEqual(errors, []);
    fs.renameSync(database, database + '.released');
    fs.renameSync(database + '.released', database);
}

async function initializationFailure() {
    const failure = new Error('SQLite migration failed');
    const original = Schema.prototype.autoupdate;
    let fail;
    Schema.prototype.autoupdate = function (callback) { fail = () => callback(failure); };
    const instance = store();
    Schema.prototype.autoupdate = original;
    const log = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);
    try {
        // A failed migration must reach callers, without querying a missing table.
        ['findOne', 'upsert', 'count', 'all', 'destroyAll', 'remove'].forEach(method => {
            instance.Session[method] = () => assert.fail('Query before successful migration: ' + method);
        });
        const sid = 'sqlite_initialization_failure';
        const operations = [
            ['get', sid], ['set', sid, { cookie: { maxAge: 60000 } }],
            ['touch', sid, {}], ['destroy', sid], ['destroySession', sid],
            ['length'], ['all'], ['clear'], ['stats']
        ];
        let completed = 0;
        const pending = operations.map(([method, ...args]) => new Promise(resolve => {
            instance[method](...args, err => { completed++; resolve(err); });
        }));
        const health = new Promise(resolve => instance.healthCheck((...args) => resolve(args)));
        let invalid;
        instance.get('bad', err => { invalid = err; });
        assert.match(invalid.message, /Invalid session ID/);
        await Promise.resolve();
        assert.equal(completed, 0, 'operations must wait for migration');
        fail();
        for (const err of await Promise.all(pending)) { assert.strictEqual(err, failure); }
        assert.deepEqual(await health, [null, false, { error: failure.message, driver: 'sqlite3' }]);
        const later = await new Promise(resolve => instance.get(sid, resolve));
        assert.strictEqual(later, failure, 'later operations must retain the migration error');
        assert.equal(logged.length, 1);
        assert.strictEqual(logged[0][1], failure);
    } finally {
        console.error = log;
        await call(instance, 'shutdown');
    }
}

async function main() {
    if (process.argv[2] === 'shutdown') { await shutdown(); }
    else if (process.argv[2] === 'initialization-failure') { await initializationFailure(); }
    else { await firstRequest(process.argv[2]); }
}
main().then(() => {
    assert.equal(path.dirname(fs.realpathSync(directory)), base);
    assert.ok(path.basename(directory).startsWith('connect-sqlite-lifecycle-'));
    fs.rmSync(directory, { recursive: true, force: true });
    console.log('SQLite lifecycle regression passed: ' + process.argv[2]);
}).catch(err => { console.error(err); process.exitCode = 1; });
