'use strict';
// Runs the real server against a fake Upstash that fails on purpose. Run with: npm test
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await sleep(100); }
}
function fakeRedis() {
  const db = { data: new Map(), reads: 'ok', writes: 'ok', setsTried: 0 };
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      const [, cmd, k] = req.url.split('/'), key = decodeURIComponent(k);
      const fail = () => { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":"down"}'); };
      if (cmd === 'set') { db.setsTried += 1; if (db.writes !== 'ok') return fail(); db.data.set(key, body); return res.end('{"result":"OK"}'); }
      if (db.reads !== 'ok') return fail();
      res.end(JSON.stringify({ result: db.data.get(key) ?? null }));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { db.url = `http://127.0.0.1:${srv.address().port}`; db.close = () => { srv.close(); srv.closeAllConnections(); }; r(db); }));
}
async function freePort() { const s = http.createServer(); await new Promise((r) => s.listen(0, r)); const p = s.address().port; await new Promise((r) => s.close(r)); return p; }
async function arcade(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, 'index.js')], { env: { ...process.env, UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '', ...env, PORT: String(port) }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  return {
    base, up: () => until(() => fetch(base + '/api/games').then((r) => r.ok)),
    api: (p, body, token) => fetch(`${base}/api/account/${p}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + (token || '') }, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) })),
    stop: () => new Promise((r) => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill(); }),
  };
}
const ACC = 'tidepool:accounts:v1';
const on = (db) => ({ UPSTASH_REDIS_REST_URL: db.url, UPSTASH_REDIS_REST_TOKEN: 'test' });

test('accounts survive restarts, failed reads and failed writes', { concurrency: true }, async (t) => {
  await Promise.all([
    t.test('a restart keeps the account and the sign-in', async () => {
      const db = await fakeRedis(); let a = await arcade(on(db));
      try {
        await a.up();
        const reg = await a.api('register', { name: 'Coral', password: 'test-pass' });
        assert.ok(reg.token, reg.error);
        await until(() => db.data.has(ACC));
        await a.stop(); a = await arcade(on(db)); await a.up();
        assert.equal((await a.api('me', null, reg.token)).account.name, 'Coral');
        assert.ok((await a.api('login', { name: 'coral', password: 'test-pass' })).token);
      } finally { await a.stop(); db.close(); }
    }),
    t.test('a database that is down at startup never gets overwritten', async () => {
      const db = await fakeRedis(); let a = await arcade(on(db));
      try {
        await a.up();
        const reg = await a.api('register', { name: 'Pearl', password: 'test-pass' });
        await until(() => db.data.has(ACC));
        await a.stop();
        const before = db.data.get(ACC); db.reads = 'down'; db.setsTried = 0;
        a = await arcade(on(db)); await a.up(); // opens anyway after 8 s
        assert.equal((await a.api('me', null, reg.token)).status, 503, 'must not claim the player is signed out');
        assert.equal((await a.api('register', { name: 'Other', password: 'test-pass' })).status, 503);
        await sleep(5500); // longer than every save timer
        assert.equal(db.setsTried, 0); assert.equal(db.data.get(ACC), before);
        db.reads = 'ok';
        await until(async () => (await a.api('me', null, reg.token)).account, 20000);
      } finally { await a.stop(); db.close(); }
    }),
    t.test('a rejected save is tried again', async () => {
      const db = await fakeRedis(); const a = await arcade(on(db));
      try {
        await a.up(); db.writes = 'down'; db.setsTried = 0;
        await a.api('register', { name: 'Urchin', password: 'test-pass' });
        await until(() => db.setsTried > 0); assert.ok(!db.data.has(ACC));
        db.writes = 'ok';
        await until(() => (db.data.get(ACC) || '').includes('Urchin'));
      } finally { await a.stop(); db.close(); }
    }),
    t.test('file storage works and every game page loads', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcade-test-')); let a = await arcade({ ARCADE_DATA_DIR: dir });
      try {
        await a.up();
        const games = await fetch(a.base + '/api/games').then((r) => r.json());
        for (const g of games.filter((x) => x.ready)) assert.equal((await fetch(`${a.base}/games/${g.id}/`)).status, 200, g.id);
        const reg = await a.api('register', { name: 'Kelp', password: 'test-pass' });
        await until(() => fs.existsSync(path.join(dir, 'accounts.json')));
        await a.stop(); a = await arcade({ ARCADE_DATA_DIR: dir }); await a.up();
        assert.equal((await a.api('me', null, reg.token)).account.name, 'Kelp');
      } finally { await a.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
    }),
  ]);
});
