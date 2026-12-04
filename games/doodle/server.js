// Doodle Reef — draw & guess. One player draws a secret word, everyone else races to guess it in chat.
'use strict';
const { makeKit } = require('../../server/roomkit');
const WORDS = require('./words');

const FAST = !!process.env.DOODLE_FAST;
const CHOOSE_MS = FAST ? 300 : 15000, REVEAL_MS = FAST ? 200 : 5500;
const ROUNDS = [2, 3, 5], TIMES = [60, 80, 100, 120];
const MAX_OPS = 6000;

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const kit = makeKit({
  gameId: 'doodle', maxPlayers: 12, bots: false, joinMidGame: true,
  newRoom: () => ({ settings: { rounds: 3, drawTime: 80, custom: [], customOnly: false }, round: 0, order: [], turnIdx: 0, drawerId: null, phase: null, word: null, choices: [], revealed: [], turnEndsAt: 0, turnStart: 0, guessed: new Map(), ops: [], used: new Set(), chat: [], turnGains: null, winnerIds: [] }),
  newPlayer: () => ({ turnGain: 0 }),
  info: (room) => ({ mode: `${room.settings.rounds} rounds · ${room.settings.drawTime}s` }),
  onJoin(room, p) { if (room.status === 'playing' && !room.order.includes(p.id)) room.order.push(p.id); },
  publicState(room, forPid) {
    const me = room.players.find((p) => p.id === forPid);
    const isDrawer = room.drawerId === forPid;
    const knows = isDrawer || room.guessed.has(forPid) || room.phase === 'reveal' || room.status === 'ended';
    return {
      type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
      players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, connected: p.connected, score: p.score, guessed: room.guessed.has(p.id), drawer: p.id === room.drawerId, gain: room.phase === 'reveal' ? p.turnGain : 0 })),
      settings: { ...room.settings, custom: room.hostId === forPid ? room.settings.custom : undefined, customCount: room.settings.custom.length },
      round: room.round, phase: room.phase, drawerId: room.drawerId, turnEndsAt: room.turnEndsAt, turnMs: room.phase === 'choose' ? CHOOSE_MS : room.settings.drawTime * 1000,
      word: knows ? room.word : null, mask: room.word ? mask(room) : null, wordLen: room.word ? room.word.length : 0,
      choices: isDrawer && room.phase === 'choose' ? room.choices : null,
      ops: room.phase === 'draw' || room.phase === 'reveal' ? room.ops : [],
      chat: room.chat.filter((c) => c.vis === 'all' || knows || c.pid === forPid).slice(-60),
      winnerIds: room.winnerIds, turnNo: room.turnNo || 0,
    };
  },
  onMessage(room, player, msg, ws) {
    if (!player) return;
    switch (msg.type) {
      case 'settings': {
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        const s = room.settings;
        if (ROUNDS.includes(msg.rounds)) s.rounds = msg.rounds;
        if (TIMES.includes(msg.drawTime)) s.drawTime = msg.drawTime;
        if (typeof msg.custom === 'string') s.custom = [...new Set(msg.custom.slice(0, 3000).split(/[,\n]/).map((w) => w.trim().replace(/\s+/g, ' ')).filter((w) => norm(w).length >= 2 && w.length <= 30))].slice(0, 200);
        if (typeof msg.customOnly === 'boolean') s.customOnly = msg.customOnly;
        kit.broadcast(room);
        break;
      }
      case 'start':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        room.players = room.players.filter((p) => p.connected);
        if (room.players.length < 2) return kit.send(ws, { type: 'error', msg: 'Need at least 2 players to doodle.' });
        if (room.settings.customOnly && room.settings.custom.length < 6) return kit.send(ws, { type: 'error', msg: 'Add at least 6 custom words, or untick "only my words".' });
        for (const p of room.players) p.score = 0;
        room.order = shuffle(room.players.map((p) => p.id));
        room.round = 1; room.turnIdx = -1; room.used = new Set(); room.chat = []; room.winnerIds = []; room.turnNo = 0;
        room.status = 'playing';
        sys(room, `🎨 Doodle Reef starts — ${room.settings.rounds} rounds, ${room.settings.drawTime}s each turn.`);
        nextTurn(room);
        break;
      case 'choose':
        if (room.phase !== 'choose' || room.drawerId !== player.id) return;
        if (msg.i >= 0 && msg.i < room.choices.length) beginDraw(room, room.choices[msg.i]);
        break;
      case 'draw': {
        if (room.phase !== 'draw' || room.drawerId !== player.id || !Array.isArray(msg.ops)) return;
        const clean = [];
        for (const op of msg.ops.slice(0, 60)) {
          if (op.t === 's' && Array.isArray(op.p) && op.p.length <= 400) clean.push({ t: 's', id: op.id | 0, c: String(op.c).slice(0, 9), w: Math.max(1, Math.min(60, op.w | 0)), p: op.p.map((v) => Math.round(Math.max(0, Math.min(1, +v || 0)) * 1000) / 1000) });
          else if (op.t === 'f') clean.push({ t: 'f', id: op.id | 0, x: Math.max(0, Math.min(1, +op.x || 0)), y: Math.max(0, Math.min(1, +op.y || 0)), c: String(op.c).slice(0, 9) });
          else if (op.t === 'c') { room.ops = []; clean.push({ t: 'c' }); }
          else if (op.t === 'u') {
            const last = [...room.ops].reverse().find((o) => o.t === 's' || o.t === 'f');
            if (last) room.ops = room.ops.filter((o) => o.id !== last.id);
            kit.broadcastRaw(room, { type: 'redraw', ops: room.ops });
          }
        }
        for (const op of clean) if (op.t !== 'c') room.ops.push(op);
        if (room.ops.length > MAX_OPS) room.ops = room.ops.slice(-MAX_OPS);
        if (clean.length) kit.broadcastRaw(room, { type: 'draw', ops: clean }, ws);
        break;
      }
      case 'guess': guess(room, player, String(msg.text || '').slice(0, 80), ws); break;
      case 'vote':
        if (room.phase !== 'draw' || room.drawerId === player.id) return;
        kit.broadcastRaw(room, { type: 'vote', pid: player.id, v: msg.v > 0 ? 1 : -1 });
        break;
      case 'next':
        if (room.hostId !== player.id || room.status !== 'ended') return;
        room.status = 'lobby'; room.phase = null; room.word = null; room.drawerId = null; room.ops = [];
        room.players = room.players.filter((p) => p.connected);
        for (const p of room.players) p.score = 0;
        kit.broadcast(room);
        break;
    }
  },
  onLeave(room, p) {
    if (room.status === 'playing' && room.drawerId === p.id && room.phase !== 'reveal') {
      clearTimeout(room.timers.turn);
      room.timers.turn = setTimeout(() => { if (!p.connected) { sys(room, `✏️ ${p.name} left — skipping their turn.`); endTurn(room); } }, 4000);
    } else if (room.status === 'playing' && room.phase === 'draw') checkAllGuessed(room);
  },
});

function sys(room, text) { room.chat.push({ t: Date.now(), kind: 'sys', text, vis: 'all' }); if (room.chat.length > 200) room.chat.shift(); }
function mask(room) {
  return [...room.word].map((ch, i) => (/[a-z0-9]/i.test(ch) ? (room.revealed.includes(i) ? ch : '_') : ch)).join('');
}
function pickWords(room) {
  const s = room.settings;
  const fresh = (list) => shuffle(list.filter((w) => !room.used.has(w.toLowerCase())));
  const custom = fresh(s.custom);
  const out = [];
  for (const tier of ['easy', 'medium', 'hard']) {
    let w;
    if (custom.length && (s.customOnly || Math.random() < 0.5)) w = custom.pop();
    if (!w) w = fresh(WORDS[tier])[0] || shuffle(WORDS[tier].slice())[0];
    out.push(w);
  }
  return [...new Set(out)];
}

function nextTurn(room) {
  kit.clearTimers(room);
  // advance to the next connected drawer; new round when the order wraps
  for (let guard = 0; guard < 50; guard++) {
    room.turnIdx++;
    if (room.turnIdx >= room.order.length) { room.turnIdx = 0; room.round++; if (room.round > room.settings.rounds) return endGame(room); sys(room, `🌊 Round ${room.round} of ${room.settings.rounds}`); }
    const p = room.players.find((x) => x.id === room.order[room.turnIdx]);
    if (p && p.connected) break;
  }
  const drawer = room.players.find((x) => x.id === room.order[room.turnIdx]);
  if (!drawer) return endGame(room);
  room.drawerId = drawer.id; room.phase = 'choose'; room.word = null; room.revealed = []; room.ops = []; room.guessed = new Map();
  room.turnNo = (room.turnNo || 0) + 1;
  for (const p of room.players) p.turnGain = 0;
  room.choices = pickWords(room);
  room.turnEndsAt = Date.now() + CHOOSE_MS;
  room.timers.turn = setTimeout(() => { if (room.phase === 'choose') beginDraw(room, room.choices[0]); }, CHOOSE_MS);
  kit.broadcastRaw(room, { type: 'turn', drawerId: drawer.id, round: room.round });
  kit.broadcast(room);
}

function beginDraw(room, word) {
  clearTimeout(room.timers.turn);
  room.word = word; room.used.add(word.toLowerCase());
  room.phase = 'draw'; room.ops = [];
  room.turnStart = Date.now();
  const ms = room.settings.drawTime * 1000;
  room.turnEndsAt = room.turnStart + ms;
  const letters = [...word].map((ch, i) => (/[a-z0-9]/i.test(ch) ? i : -1)).filter((i) => i >= 0);
  const hints = word.length >= 9 ? [0.4, 0.6, 0.8] : word.length >= 4 ? [0.5, 0.75] : [0.7];
  hints.forEach((f, k) => {
    room.timers['h' + k] = setTimeout(() => {
      if (room.phase !== 'draw') return;
      const left = letters.filter((i) => !room.revealed.includes(i));
      if (left.length > 1) { room.revealed.push(left[Math.floor(Math.random() * left.length)]); kit.broadcastRaw(room, { type: 'hint' }); kit.broadcast(room); }
    }, ms * f);
  });
  room.timers.turn = setTimeout(() => endTurn(room), ms);
  const d = room.players.find((x) => x.id === room.drawerId);
  sys(room, `✏️ ${d ? d.name : '?'} is drawing (${word.replace(/[a-z0-9]/gi, '_').length} letters)`);
  kit.broadcast(room);
}

function guess(room, p, text, ws) {
  const t = text.trim(); if (!t) return;
  const isDrawer = room.drawerId === p.id;
  const knows = isDrawer || room.guessed.has(p.id);
  if (room.status === 'playing' && room.phase === 'draw' && !knows) {
    const g = norm(t), w = norm(room.word);
    if (g === w) {
      const frac = Math.max(0, (room.turnEndsAt - Date.now()) / (room.settings.drawTime * 1000));
      const order = room.guessed.size;
      const pts = Math.max(50, Math.round(100 + 300 * frac) - order * 20);
      room.guessed.set(p.id, { pts, order });
      p.score += pts; p.turnGain = pts;
      const d = room.players.find((x) => x.id === room.drawerId);
      if (d) { const dp = 60; d.score += dp; d.turnGain += dp; }
      room.chat.push({ t: Date.now(), kind: 'correct', pid: p.id, text: `${p.name} guessed the word! +${pts}`, vis: 'all' });
      kit.broadcastRaw(room, { type: 'correct', pid: p.id, pts, order });
      if (!checkAllGuessed(room)) kit.broadcast(room);
      return;
    }
    if (w.length >= 4 && lev(g, w) === 1) kit.send(ws, { type: 'close', text: t });
    room.chat.push({ t: Date.now(), kind: 'msg', pid: p.id, name: p.name, text: t, vis: 'all' });
  } else {
    // people who know the word can only talk among themselves while drawing is on
    room.chat.push({ t: Date.now(), kind: 'msg', pid: p.id, name: p.name, text: t, vis: room.status === 'playing' && room.phase === 'draw' && knows ? 'known' : 'all' });
  }
  if (room.chat.length > 200) room.chat.shift();
  kit.broadcast(room);
}

function checkAllGuessed(room) {
  if (room.phase !== 'draw') return false;
  const guessers = room.players.filter((p) => p.connected && p.id !== room.drawerId);
  if (guessers.length && guessers.every((p) => room.guessed.has(p.id))) { endTurn(room); return true; }
  return false;
}

function endTurn(room) {
  kit.clearTimers(room);
  if (room.status !== 'playing') return;
  const nobody = room.guessed.size === 0;
  room.phase = 'reveal';
  sys(room, `💡 The word was "${room.word || '?'}"${nobody ? ' — nobody got it!' : ''}`);
  kit.broadcastRaw(room, { type: 'reveal', word: room.word, nobody });
  room.turnEndsAt = Date.now() + REVEAL_MS;
  kit.broadcast(room);
  room.timers.turn = setTimeout(() => nextTurn(room), REVEAL_MS);
}

function endGame(room) {
  kit.clearTimers(room);
  room.status = 'ended'; room.phase = null; room.drawerId = null;
  const best = Math.max(...room.players.map((p) => p.score));
  room.winnerIds = room.players.filter((p) => p.score === best).map((p) => p.id);
  kit.report(room, kit.placesByScore(room.players), `${room.settings.rounds} rounds`);
  sys(room, `🏆 ${room.players.filter((p) => room.winnerIds.includes(p.id)).map((p) => p.name).join(' & ')} wins with ${best} points!`);
  kit.broadcast(room);
}

module.exports = kit.module;
