// Shared room plumbing for arcade games: join/rejoin, host, spectators, bots, broadcast, cleanup.
// A game supplies publicState(room, pid), onMessage(room, player, msg, ws) and optional hooks.
'use strict';
const cleanUid = (u, fallback) => (typeof u === 'string' && /^[a-z0-9]{6,40}$/i.test(u) ? u : fallback);
const crypto = require('crypto');

const COLORS = ['#ff7a8a', '#4fd1c5', '#f6c453', '#9f7aea', '#63b3ed', '#f6ad55', '#68d391', '#f687b3', '#fc8181', '#76e4f7'];
const BOT_NAMES = [['Captain Crab', '🦀'], ['Sir Squid', '🦑'], ['Turtle Tess', '🐢'], ['Puffy', '🐡'], ['Lady Lobster', '🦞'], ['Jelly Joe', '🪼'], ['Dolly Dolphin', '🐬'], ['Sammy Seal', '🦭']];

function makeKit(opts) {
  const { gameId, maxPlayers, publicState, onMessage, onLeave, info, newRoom, newPlayer } = opts;
  let hub = null;
  const rooms = new Map();

  const send = (ws, msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };
  function broadcast(room) {
    for (const p of room.players) if (p.ws) send(p.ws, publicState(room, p.id));
    for (const s of room.spectators) send(s, publicState(room, s.pid));
  }
  function broadcastRaw(room, msg, exceptWs) {
    for (const p of room.players) if (p.ws && p.ws !== exceptWs) send(p.ws, msg);
    for (const s of room.spectators) if (s !== exceptWs) send(s, msg);
  }
  function addLog(room, entry) { room.log.push({ t: Date.now(), ...entry }); if (room.log.length > 80) room.log.shift(); }

  function roomInfo(room) {
    const host = room.players.find((p) => p.id === room.hostId);
    return { game: gameId, code: room.code, status: room.status === 'lobby' ? 'lobby' : room.status === 'ended' ? 'ended' : 'playing',
      players: room.players.filter((p) => !p.bot && p.connected).length, max: maxPlayers, host: host ? host.name : null, ...(info ? info(room) : {}) };
  }

  function createRoom() {
    const room = { code: hub.newCode(), players: [], spectators: new Set(), hostId: null, status: 'lobby', log: [], created: Date.now(), timers: {}, ...(newRoom ? newRoom() : {}) };
    rooms.set(room.code, room);
    hub.register(room.code, gameId, () => roomInfo(room));
    return room;
  }
  function freeColor(room) { const used = new Set(room.players.map((x) => x.color)); return COLORS.find((c) => !used.has(c)) || COLORS[room.players.length % COLORS.length]; }
  function addBot(room) {
    if (room.players.length >= maxPlayers) return null;
    const used = new Set(room.players.map((x) => x.name));
    const pick = BOT_NAMES.find(([n]) => !used.has(n)) || ['Bot ' + room.players.length, '🤖'];
    const b = { id: 'bot-' + crypto.randomUUID().slice(0, 8), name: pick[0], avatar: pick[1], color: freeColor(room), bot: true, connected: true, ws: null, score: 0, ...(newPlayer ? newPlayer(room) : {}) };
    room.players.push(b);
    addLog(room, { kind: 'info', text: `🤖 ${b.name} joined.` });
    return b;
  }
  // places by score (ties share a place) for leaderboard reports
  function placesByScore(players, scoreOf = (p) => p.score) {
    const sorted = players.slice().sort((a, b) => scoreOf(b) - scoreOf(a));
    let place = 0, last = null;
    return sorted.map((p, i) => { const sc = scoreOf(p); if (sc !== last) { place = i + 1; last = sc; } return { p, place, score: sc }; });
  }
  // send a finished match to the arcade leaderboard; entries: [{ p, place?, won?, score? }]
  function report(room, entries, label) {
    if (!hub || !hub.report) return null;
    return hub.report(gameId, entries.map(({ p, place, won, score }) => ({ uid: p.uid, name: p.name, avatar: p.avatar, bot: !!p.bot, place, won, score })), label);
  }
  const clearTimers = (room) => { for (const k in room.timers) { clearTimeout(room.timers[k]); clearInterval(room.timers[k]); } };

  function handleConnection(ws) {
    ws.room = null; ws.pid = null;
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      const room = ws.room;
      const player = room && room.players.find((p) => p.id === ws.pid);
      if (msg.type === 'create' || msg.type === 'join') {
        let r;
        if (msg.type === 'create') r = createRoom();
        else {
          r = rooms.get(String(msg.code || '').toUpperCase());
          if (!r) return send(ws, { type: 'error', msg: 'Room not found. Check the code?', fatal: true });
        }
        const who = hub.identify ? hub.identify(msg, null) : { uid: null, name: null, avatar: null };
        if (who.avatar) msg.avatar = who.avatar;
        const name = who.name || String(msg.name || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Player';
        const pid = typeof msg.pid === 'string' && msg.pid.length <= 40 ? msg.pid : crypto.randomUUID();
        ws.room = r; ws.pid = pid;
        let p = r.players.find((x) => x.id === pid);
        if (p) {
          if (p.ws && p.ws !== ws) try { p.ws.close(); } catch {}
          p.ws = ws; p.connected = true; p.name = name; p.uid = (who.uid || pid);
          if (!r.hostId || !r.players.some((x) => x.id === r.hostId && !x.bot && x.connected)) r.hostId = p.id; // rejoining player takes over an empty host seat
        } else if ((r.status === 'lobby' || opts.joinMidGame) && r.players.length < maxPlayers) {
          const avatar = typeof msg.avatar === 'string' && hub.avatars.includes(msg.avatar) && !r.players.some((x) => x.avatar === msg.avatar) ? msg.avatar : hub.avatars.find((a) => !r.players.some((x) => x.avatar === a));
          p = { id: pid, uid: (who.uid || pid), name, avatar, color: freeColor(r), bot: false, connected: true, ws, score: 0, ...(newPlayer ? newPlayer(r) : {}) };
          r.players.push(p);
          if (!r.hostId) r.hostId = pid;
          addLog(r, { kind: 'info', text: `${name} joined.` });
          if (opts.onJoin) opts.onJoin(r, p);
        } else {
          r.spectators.add(ws);
          send(ws, { type: 'toast', msg: r.status === 'lobby' ? 'Room is full — you are watching.' : 'Game in progress — you are watching.' });
        }
        send(ws, { type: 'joined', code: r.code, pid });
        broadcast(r);
        return;
      }
      if (!room) return;
      if (msg.type === 'react' && player) {
        const emoji = ['👏', '🔥', '😮', '😂', '😭', '💀'].includes(msg.emoji) ? msg.emoji : null;
        if (emoji) broadcastRaw(room, { type: 'react', pid: player.id, emoji });
        return;
      }
      if (msg.type === 'addBot' && player && room.hostId === player.id && room.status === 'lobby' && opts.bots) { addBot(room); broadcast(room); return; }
      if (msg.type === 'removeBot' && player && room.hostId === player.id && room.status === 'lobby') { room.players = room.players.filter((x) => !(x.bot && x.id === msg.id)); broadcast(room); return; }
      onMessage(room, player, msg, ws);
    });
    ws.on('close', () => {
      const room = ws.room;
      if (!room) return;
      room.spectators.delete(ws);
      const p = room.players.find((x) => x.ws === ws);
      if (!p) return;
      p.connected = false; p.ws = null;
      if (room.status === 'lobby') { room.players = room.players.filter((x) => x !== p); addLog(room, { kind: 'info', text: `${p.name} left.` }); }
      if (room.hostId === p.id) room.hostId = (room.players.find((x) => !x.bot && x.connected) || {}).id || null;
      if (onLeave) onLeave(room, p);
      broadcast(room);
    });
  }

  setInterval(() => {
    for (const [code, r] of rooms) {
      const anyone = r.players.some((p) => !p.bot && p.connected) || r.spectators.size;
      if (anyone) { r.emptySince = 0; continue; }
      if (!r.emptySince) r.emptySince = Date.now();
      if (Date.now() - r.emptySince > 3 * 60 * 1000) { clearTimers(r); rooms.delete(code); hub.unregister(code); }
    }
  }, 30 * 1000);

  return {
    send, broadcast, broadcastRaw, addLog, addBot, clearTimers, rooms, report, placesByScore,
    module: { id: gameId, init(h) { hub = h; }, handleConnection },
  };
}

module.exports = { makeKit };
