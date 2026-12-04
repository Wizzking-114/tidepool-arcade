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

// ---------- shared room-code registry ----------
const registry = new Map(); // code -> { game, getInfo }
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const hub = {
  avatars: catalog.AVATARS,
  newCode() {
    let c;
    do { c = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join(''); } while (registry.has(c));
    return c;
  },
  register(code, game, getInfo) { registry.set(code, { game, getInfo }); },
  unregister(code) { registry.delete(code); },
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

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }

  // --- API ---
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

server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`Tidepool Arcade running at http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  On your network: http://${ip}:${PORT}`);
  console.log(`Games: ${Object.keys(games).join(', ')}`);
});
