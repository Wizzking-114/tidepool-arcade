// Tidepool Arcade — one server for the hub page and every game.
// Each game lives in games/<id>/ with server.js (module), public/ (client) and optionally shared/.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3300;
const ROOT = path.join(__dirname, '..');
const HUB_PUBLIC = path.join(ROOT, 'public');
const catalog = require('./catalog');
const stats = require('./stats');
const accounts = require('./accounts');
const progress = require('./progress');
progress.init({ stats, games: catalog.GAMES.filter((g) => g.ready) });

// live leaderboard + progress push (Server-Sent Events)
const liveClients = new Set();
const pushLive = () => { for (const res of liveClients) res.write('data: update\n\n'); };
stats.onChange(pushLive);
progress.onChange(pushLive);
setInterval(() => { for (const res of liveClients) res.write(': ping\n\n'); }, 25000).unref();

// ---------- shared room-code registry ----------
const registry = new Map(); // code -> { game, getInfo }
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const hub = {
  avatars: catalog.AVATARS,
  identify: (msg, fallback) => accounts.identify(msg, fallback),
  newCode() {
    let c;
    do { c = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join(''); } while (registry.has(c));
    return c;
  },
  register(code, game, getInfo) { registry.set(code, { game, getInfo }); },
  unregister(code) { registry.delete(code); },
  // games call this when a match finishes: results = [{ uid, name, avatar, place, won?, score?, bot? }]
  report(game, results, label) {
    try { progress.record(game, results); } catch (e) { console.warn('progress failed', e.message); }
    try { return stats.report(game, results, label); } catch (e) { console.warn('report failed', e.message); return null; }
  },
};

// ---------- load game modules ----------
const games = {};
for (const g of catalog.GAMES) {
  if (!g.ready) continue;
  const mod = require(path.join(ROOT, 'games', g.id, 'server.js'));
  mod.init(hub);
  games[g.id] = { mod, wss: new WebSocketServer({ noServer: true }) };
  games[g.id].wss.on('connection', (ws) => mod.handleConnection(ws));
}

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ico': 'image/x-icon' };

function sendFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}
function sendJSON(res, obj, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
// resolve a URL path inside a base folder; null if it escapes
function inside(base, rel) {
  const f = path.join(base, path.normalize('/' + rel));
  return f.startsWith(base) ? f : null;
}

// ---------- accounts API ----------
function readJSON(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 4000) { req.destroy(); resolve(null); } });
    req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { resolve(null); } });
  });
}
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
async function accountApi(req, res, action) {
  if (!accounts.isLoaded()) return sendJSON(res, { error: 'Server is still starting — try again in a moment.' }, 503);
  if (action === 'me' && req.method === 'GET') { const a = accounts.verify(bearer(req)); return a ? sendJSON(res, { account: a }) : sendJSON(res, { error: 'Not signed in' }, 401); }
  if (req.method !== 'POST') return sendJSON(res, { error: 'Use POST' }, 405);
  const body = await readJSON(req);
  if (!body) return sendJSON(res, { error: 'Bad request' }, 400);
  let out;
  if (action === 'register') out = await accounts.register(body, clientIp(req), catalog.AVATARS);
  else if (action === 'login') out = await accounts.login(body, clientIp(req));
  else if (action === 'logout') { accounts.logout(bearer(req)); out = { ok: true }; }
  else if (action === 'avatar') { const a = accounts.setAvatar(bearer(req), body.avatar, catalog.AVATARS); out = a ? { account: a } : { error: 'Not signed in' }; }
  else return sendJSON(res, { error: 'Unknown' }, 404);
  return sendJSON(res, out, out.error ? 400 : 200);
}

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }

  // --- API ---
  if (url.startsWith('/api/account/')) return accountApi(req, res, url.slice(13));
  if (url === '/api/leaderboard') {
    const q = new URL(req.url, 'http://x').searchParams;
    const period = q.get('period') === 'all' ? 'all' : 'week';
    const game = catalog.GAMES.some((g) => g.id === q.get('game')) ? q.get('game') : 'all';
    const b = stats.board({ period, game });
    const uid = q.get('uid');
    if (uid && /^[a-z0-9]{6,40}$/i.test(uid)) b.me = stats.rankOf(uid, { period, game });
    const lv = progress.levels([...b.rows.map((r) => r.uid), ...(b.me ? [b.me.uid] : [])]);
    for (const r of b.rows) r.level = lv[r.uid] || 1;
    if (b.me) b.me.level = lv[b.me.uid] || 1;
    return sendJSON(res, b);
  }
  if (url === '/api/progress' || url === '/api/progress/news') {
    const q = new URL(req.url, 'http://x').searchParams, uid = q.get('uid');
    if (!uid || !/^[a-z0-9]{6,40}$/i.test(uid)) return sendJSON(res, { error: 'Bad uid' }, 400);
    if (url === '/api/progress') return sendJSON(res, progress.view(uid));
    const since = Number(q.get('since'));
    return sendJSON(res, { latest: progress.latestNewsId(), news: Number.isFinite(since) && since >= 0 ? progress.newsFor(uid, since) : [] });
  }
  if (url === '/api/cup') return sendJSON(res, progress.cup());
  if (url === '/api/live') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 5000\n\n');
    liveClients.add(res);
    req.on('close', () => liveClients.delete(res));
    return;
  }
  if (url === '/api/games') return sendJSON(res, catalog.GAMES.map(({ id, name, tagline, players, ready, accent, icon }) => ({ id, name, tagline, players, ready, accent, icon })));
  if (url === '/api/rooms') {
    const list = [];
    for (const [, r] of registry) { const info = r.getInfo(); if (info && info.players > 0) list.push(info); }
    list.sort((a, b) => (a.status === 'lobby' ? 0 : 1) - (b.status === 'lobby' ? 0 : 1));
    return sendJSON(res, list.slice(0, 30));
  }
  const m = url.match(/^\/api\/room\/([A-Za-z]{4})$/);
  if (m) {
    const r = registry.get(m[1].toUpperCase());
    return r ? sendJSON(res, r.getInfo()) : sendJSON(res, { error: 'Room not found' }, 404);
  }

  // --- game pages: /games/<id>/... ---
  const g = url.match(/^\/games\/([a-z0-9-]+)(\/.*)?$/);
  if (g) {
    const id = g[1], rest = g[2] || '/';
    if (!games[id]) { res.writeHead(404); return res.end('Unknown game'); }
    if (rest === '/' || rest === '') {
      if (!url.endsWith('/')) { res.writeHead(301, { Location: url + '/' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '') }); return res.end(); }
      return sendFile(res, path.join(ROOT, 'games', id, 'public', 'index.html'));
    }
    if (rest === '/rules.js') return sendFile(res, path.join(ROOT, 'games', id, 'shared', 'rules.js'));
    const f = inside(path.join(ROOT, 'games', id, 'public'), rest);
    return f ? sendFile(res, f) : (res.writeHead(403), res.end());
  }

  // --- hub ---
  if (url === '/' ) return sendFile(res, path.join(HUB_PUBLIC, 'index.html'));
  if (url === '/catalog.js') return sendFile(res, path.join(__dirname, 'catalog.js'));
  const f = inside(HUB_PUBLIC, url);
  return f ? sendFile(res, f) : (res.writeHead(403), res.end());
});

// WebSocket upgrade: /ws/<gameId>
server.on('upgrade', (req, socket, head) => {
  const m = (req.url || '').match(/^\/ws\/([a-z0-9-]+)/);
  const g = m && games[m[1]];
  if (!g) return socket.destroy();
  g.wss.handleUpgrade(req, socket, head, (ws) => g.wss.emit('connection', ws, req));
});

// Wait for saved data before opening, but never longer than 8 s: if the database is down, people can still play
// (scores and sign-in come back once it answers).
const dataReady = Promise.all([stats.ready, accounts.ready, progress.ready]);
Promise.race([dataReady, new Promise((r) => setTimeout(r, 8000))]).then(() => server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`Tidepool Arcade running at http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  On your network: http://${ip}:${PORT}`);
  console.log(`Games: ${Object.keys(games).join(', ')}`);
}));

// save the leaderboard before Render restarts or redeploys the server
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { await Promise.allSettled([stats.flush(), accounts.flush(), progress.flush()]); process.exit(0); });
