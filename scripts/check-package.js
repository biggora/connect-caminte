'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const documentation = [
    'README.md',
    'LICENSE',
    'CHANGELOG.md',
    'CONTRIBUTING.md',
    'docs/MIGRATION.md',
    'docs/SECURITY.md',
    'docs/EXPRESS5-COMPAT.md'
];

const root = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const temporaryBase = fs.realpathSync(os.tmpdir());
const temporary = fs.mkdtempSync(path.join(temporaryBase, pkg.name + '-package-'));
const consumer = path.join(temporary, 'consumer');
const env = { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' };
delete env.CAMINTE_CORE;

const npmCli = process.env.npm_execpath || [
    path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')
].find(candidate => fs.existsSync(candidate));
assert.ok(npmCli, 'Cannot locate npm; run with npm exec -- node scripts/check-package.js');

const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'PATH';
env[pathKey] = [path.dirname(process.execPath), path.dirname(npmCli), env[pathKey]].join(path.delimiter);

function node(args, cwd = consumer) {
    return execFileSync(process.execPath, args, {
        cwd, env, encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024
    });
}

function npm(args, cwd = consumer) {
    return node([npmCli, ...args], cwd);
}

function install(dependencies, cwd = consumer) {
    npm(['install', '--omit=dev', '--ignore-scripts=false', '--no-audit', '--no-fund',
        '--package-lock=false', ...dependencies], cwd);
}

function checkDocumentation(installed) {
    for (const filename of documentation) {
        assert.ok(fs.statSync(path.join(installed, filename)).isFile(), 'Missing ' + filename);
        const markdown = fs.readFileSync(path.join(installed, filename), 'utf8')
            .replace(/^```[^\n]*\n[\s\S]*?^```/gm, '');
        for (const match of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
            if (/^(?:[a-z]+:|#)/i.test(match[1])) {
                continue;
            }
            const target = decodeURIComponent(match[1].split('#')[0]);
            assert.ok(fs.existsSync(path.resolve(installed, path.dirname(filename), target)),
                filename + ' links to missing ' + match[1]);
        }
    }
}

async function check() {
    console.log('Checking ' + pkg.name + '@' + pkg.version + ' on ' + process.version);
    const [archive] = JSON.parse(npm(['pack', '--json', '--ignore-scripts',
        '--pack-destination', temporary], root));
    const contents = archive.files.map(file => file.path);
    for (const filename of documentation) {
        assert.ok(contents.includes(filename), 'Archive is missing ' + filename);
    }
    assert.ok(!contents.some(filename =>
        /^(?:test\/|scripts\/|docs\/maintenance\/|\.github\/|\.claude\/|\.serena\/|node_modules\/|AGENTS\.md$|CLAUDE\.md$)/.test(filename)),
    'Archive contains development-only files');
    fs.mkdirSync(consumer);
    fs.writeFileSync(path.join(consumer, 'package.json'),
        JSON.stringify({ name: 'package-consumer', private: true, version: '0.0.0' }));
    install([path.join(temporary, archive.filename)]);
    const installed = path.join(consumer, 'node_modules', pkg.name);
    assert.ok(!fs.lstatSync(installed).isSymbolicLink(), 'Expected an archive install, not a link');
    assert.equal(JSON.parse(fs.readFileSync(path.join(installed, 'package.json'))).version, pkg.version);
    checkDocumentation(installed);
    install(['express@' + pkg.devDependencies.express,
        'express5@' + pkg.devDependencies.express5,
        'express-session@' + pkg.devDependencies['express-session'],
        'sqlite3@' + pkg.devDependencies.sqlite3,
        'typescript@' + pkg.devDependencies.typescript,
        '@types/express-session@' + pkg.devDependencies['@types/express-session']]);
    fs.writeFileSync(path.join(consumer, 'check.cjs'), `
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const session = require('express-session');
const Store = require('connect-caminte')(session);

function request(port, route, cookie) {
    return new Promise((resolve, reject) => {
        const req = http.get({ host: '127.0.0.1', port, path: route,
            agent: false, headers: cookie ? { cookie } : {} }, res => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => resolve({ status: res.statusCode,
                headers: res.headers, body: JSON.parse(body) }));
        });
        req.on('error', reject);
        req.setTimeout(5000, () => req.destroy(new Error('HTTP timeout')));
    });
}

async function check(express, options = { driver: 'memory' }, savedCookie) {
    const store = new Store({ clear_interval: 1, maxAge: 60000, ...options });
    const app = express();
    app.use(session({ secret: 'package-installation-test-secret', store,
        resave: false, saveUninitialized: false, cookie: { maxAge: 60000 } }));
    app.get('/', (req, res) => {
        req.session.views = (req.session.views || 0) + 1;
        res.json({ views: req.session.views });
    });
    app.get('/logout', (req, res, next) => {
        req.session.destroy(error => {
            if (error) { return next(error); }
            res.json({ destroyed: true });
        });
    });
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const port = server.address().port;
        const first = await request(port, '/', savedCookie);
        assert.equal(first.status, 200);
        assert.equal(first.body.views, savedCookie ? 3 : 1);
        const cookie = first.headers['set-cookie'][0].split(';')[0];
        const second = await request(port, '/', cookie);
        assert.equal(second.status, 200);
        assert.equal(second.body.views, savedCookie ? 4 : 2);
        if (options.driver === 'sqlite3' && !savedCookie) { return cookie; }
        assert.equal((await request(port, '/logout', cookie)).body.destroyed, true);
        assert.equal((await request(port, '/', cookie)).body.views, 1);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        await new Promise((resolve, reject) => store.shutdown(error => error ? reject(error) : resolve()));
        await new Promise((resolve, reject) => store.close(error => error ? reject(error) : resolve()));
    }
}
async function main() {
    for (const name of ['express', 'express5']) {
        const express = require(name);
        await check(express);
        const options = { driver: 'sqlite3', db: { database: path.join(__dirname, name + '.sqlite') } };
        const cookie = await check(express, options);
        await check(express, options, cookie);
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
`);
    const sessions = spawnSync(process.execPath, ['check.cjs'], {
        cwd: consumer, env, encoding: 'utf8', timeout: 30000
    });
    assert.equal(sessions.status, 0, sessions.stdout + sessions.stderr);
    assert.equal(sessions.stderr, '', 'Session checks must not hide native SQLite errors');
    fs.writeFileSync(path.join(consumer, 'check.ts'), `
import session = require('express-session');
import connectCaminte = require('connect-caminte');
const Store = connectCaminte(session);
const store = new Store({ driver: 'memory', maxAge: 60000, clear_interval: 0 });
store.shutdown();
`);
    node(['node_modules/typescript/bin/tsc', '--noEmit', '--strict',
        '--module', 'nodenext', '--moduleResolution', 'nodenext', '--target', 'ES2020', 'check.ts']);
    console.log('Installed store uses caminte@' +
        JSON.parse(fs.readFileSync(path.join(consumer, 'node_modules/caminte/package.json'))).version);
}

check().then(() => {
    // Only remove the newly created directory directly inside the resolved temp directory.
    assert.equal(path.dirname(fs.realpathSync(temporary)), temporaryBase);
    assert.ok(path.basename(temporary).startsWith(pkg.name + '-package-'));
    fs.rmSync(temporary, { recursive: true, force: true });
    console.log('Archive installation, documentation and consumer checks passed.');
}).catch(error => {
    console.error(error);
    console.error('Failed consumer project retained at ' + temporary);
    process.exitCode = 1;
});
