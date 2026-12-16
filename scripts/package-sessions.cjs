'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const session = require('express-session');
const Store = require('connect-caminte')(session);
const [expressName, phase, database, stateFile] = process.argv.slice(2);

function request(server, route, cookie) {
    return new Promise((resolve, reject) => {
        const req = http.get({ host: '127.0.0.1', port: server.address().port,
            path: route, agent: false, headers: cookie ? { cookie } : {} }, res => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => {
                try {
                    assert.equal(res.statusCode, 200, body);
                    resolve({ body: JSON.parse(body), cookie: res.headers['set-cookie']?.[0].split(';')[0] });
                } catch (err) { reject(err); }
            });
        });
        req.setTimeout(5000, () => req.destroy(new Error('HTTP timeout')));
        req.on('error', reject);
    });
}

async function main() {
    const errors = [];
    const store = new Store({ driver: 'sqlite3', db: { database },
        clear_interval: 1, maxAge: 60000 });
    store.on('error', err => errors.push(err.message));
    let callbacks = 0;
    const stop = method => new Promise((resolve, reject) => store[method](err => {
        callbacks++;
        if (err) { reject(err); } else { resolve(); }
    }));
    const shutdown = async () => {
        await Promise.all([stop('shutdown'), stop('close'), stop('shutdown')]);
        await stop('close');
        assert.equal(callbacks, 4);
        assert.deepEqual(errors, []);
        assert.ok(fs.statSync(database).size > 0);
        fs.renameSync(database, database + '.released');
        fs.renameSync(database + '.released', database);
    };
    if (phase === 'immediate') {
        await shutdown();
        return;
    }

    const app = require(expressName)();
    app.use(session({ secret: 'package-installation-test-secret', store,
        resave: false, saveUninitialized: false, cookie: { maxAge: 60000 } }));
    app.get('/increment', (req, res) => {
        req.session.views = (req.session.views || 0) + 1;
        res.json({ views: req.session.views });
    });
    app.get('/read', (req, res) => res.json({ views: req.session.views || 0 }));
    app.get('/logout', (req, res, next) => req.session.destroy(err => {
        if (err) { return next(err); }
        res.json({ destroyed: true });
    }));
    const server = await new Promise(resolve => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    try {
        // Request immediately after listen; no schema access or readiness polling.
        if (phase === 'write') {
            const first = await request(server, '/increment');
            assert.equal(first.body.views, 1);
            assert.ok(first.cookie);
            assert.equal((await request(server, '/read', first.cookie)).body.views, 1);
            assert.equal((await request(server, '/increment', first.cookie)).body.views, 2);
            fs.writeFileSync(stateFile, JSON.stringify({ cookie: first.cookie }));
        } else {
            const { cookie } = JSON.parse(fs.readFileSync(stateFile));
            if (phase === 'restart') {
                assert.equal((await request(server, '/read', cookie)).body.views, 2);
                assert.equal((await request(server, '/increment', cookie)).body.views, 3);
            } else {
                assert.equal(phase, 'logout');
                assert.equal((await request(server, '/read', cookie)).body.views, 3);
                assert.equal((await request(server, '/logout', cookie)).body.destroyed, true);
                assert.equal((await request(server, '/read', cookie)).body.views, 0);
                assert.equal((await request(server, '/increment', cookie)).body.views, 1);
            }
        }
    } finally {
        try {
            await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
        } finally {
            await shutdown();
        }
    }
}

main().then(() => console.log(JSON.stringify({ expressName, phase, pid: process.pid }))).catch(err => {
    console.error(err);
    process.exitCode = 1;
});
