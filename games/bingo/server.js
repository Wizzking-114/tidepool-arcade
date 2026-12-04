// Reef Bingo — auto caller, C-O-R-A-L cards, golden balls, patterns per round, false-claim penalty, bots.
'use strict';
const { makeKit } = require('../../server/roomkit');

const LETTERS = ['C', 'O', 'R', 'A', 'L'];
const PATTERNS = {
  line: { name: 'Any Line', desc: 'Complete any row, column or diagonal.' },
  corners: { name: 'Four Corners', desc: 'Mark all four corners.' },
  x: { name: 'Big X', desc: 'Mark both diagonals.' },
  frame: { name: 'Picture Frame', desc: 'Mark the whole outer edge.' },
  blackout: { name: 'Blackout', desc: 'Mark every square on your card!' },
};
const ROUND_PATTERNS = ['line', 'corners', 'x', 'frame', 'blackout'];
const SPEEDS = { slow: 6000, normal: 4000, fast: 2500 };
const callMs = (room) => (process.env.BINGO_FAST ? 40 : SPEEDS[room.speed]);
const WIN_POINTS = 50, GOLD_POINTS = 5, FALSE_PENALTY = 10, FREEZE_MS = 6000;

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function makeCard() {
  const card = [];
  for (let c = 0; c < 5; c++) {
    const nums = shuffle(Array.from({ length: 15 }, (_, i) => c * 15 + i + 1)).slice(0, 5);
    for (let r = 0; r < 5; r++) card[r * 5 + c] = nums[r];
  }
  card[12] = 0; // free square
  return card;
}
// indices (0..24) that must be marked for a pattern; for 'line' returns list of candidate lines
function lines() {
  const L = [];
  for (let i = 0; i < 5; i++) { L.push([0, 1, 2, 3, 4].map((c) => i * 5 + c)); L.push([0, 1, 2, 3, 4].map((r) => r * 5 + i)); }
  L.push([0, 6, 12, 18, 24]); L.push([4, 8, 12, 16, 20]);
  return L;
}
const LINES = lines();
function targets(pattern) {
  if (pattern === 'line') return LINES;
  if (pattern === 'corners') return [[0, 4, 20, 24]];
  if (pattern === 'x') return [[0, 6, 12, 18, 24, 4, 8, 16, 20]];
  if (pattern === 'frame') return [[0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24]];
  return [Array.from({ length: 25 }, (_, i) => i)];
}
const marked = (p, i) => i === 12 || p.daubs.has(p.card[i]);
function need(p, pattern) { return Math.min(...targets(pattern).map((t) => t.filter((i) => !marked(p, i)).length)); }

const kit = makeKit({
  gameId: 'bingo', maxPlayers: 30, bots: true,
  newRoom: () => ({ round: 0, maxRounds: 5, speed: 'normal', called: [], golden: new Set(), bag: [], pattern: null, roundWinner: null, winnerIds: [], callNo: 0 }),
  newPlayer: () => ({ card: [], daubs: new Set(), frozenUntil: 0, golds: 0 }),
  info: (room) => ({ mode: room.status === 'lobby' ? `${room.maxRounds} rounds` : PATTERNS[room.pattern] ? PATTERNS[room.pattern].name : '' }),
  publicState(room, forPid) {
    const me = room.players.find((p) => p.id === forPid);
    return {
      type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
      players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, bot: !!p.bot, connected: p.bot || p.connected, score: p.score,
        need: room.pattern && p.card.length ? need(p, room.pattern) : null, frozen: p.frozenUntil > Date.now() })),
      card: me ? me.card : [], daubs: me ? [...me.daubs] : [], frozenUntil: me ? me.frozenUntil : 0,
      called: room.called, golden: [...room.golden], round: room.round, maxRounds: room.maxRounds, speed: room.speed, callMs: callMs(room),
      pattern: room.pattern, patternInfo: PATTERNS[room.pattern] || null, roundWinner: room.roundWinner, winnerIds: room.winnerIds,
      nextCallAt: room.nextCallAt || 0, log: room.log.slice(-30), letters: LETTERS,
    };
  },
  onMessage(room, player, msg, ws) {
    if (!player) return;
    switch (msg.type) {
      case 'settings':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        if ([3, 5].includes(msg.rounds)) room.maxRounds = msg.rounds;
        if (SPEEDS[msg.speed]) room.speed = msg.speed;
        kit.broadcast(room);
        break;
      case 'start':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        room.players = room.players.filter((p) => p.bot || p.connected);
        for (const p of room.players) p.score = 0;
        room.round = 0; room.winnerIds = []; room.log = [];
        startRound(room);
        break;
      case 'daub': {
        if (room.status !== 'playing') return;
        const n = msg.n | 0;
        if (!player.card.includes(n) || n === 0) return;
        if (!room.called.includes(n)) return kit.send(ws, { type: 'error', msg: `${label(n)} hasn't been called yet!` });
        if (player.daubs.has(n)) return;
        player.daubs.add(n);
        if (room.golden.has(n)) { player.score += GOLD_POINTS; player.golds++; kit.send(ws, { type: 'gold', n, pts: GOLD_POINTS }); }
        kit.broadcast(room);
        break;
      }
      case 'claim': claim(room, player, ws); break;
      case 'next':
        if (room.hostId !== player.id) return;
        if (room.status === 'roundEnd') startRound(room);
        else if (room.status === 'ended') { room.status = 'lobby'; room.round = 0; room.called = []; room.pattern = null; for (const p of room.players) { p.score = 0; p.card = []; p.daubs = new Set(); } room.players = room.players.filter((p) => p.bot || p.connected); kit.broadcast(room); }
        break;
    }
  },
});

const label = (n) => LETTERS[Math.floor((n - 1) / 15)] + '-' + n;

function startRound(room) {
  kit.clearTimers(room);
  room.round++;
  room.pattern = ROUND_PATTERNS[(room.round - 1) % ROUND_PATTERNS.length];
  if (room.round === room.maxRounds) room.pattern = 'blackout';
  room.bag = shuffle(Array.from({ length: 75 }, (_, i) => i + 1));
  room.called = []; room.golden = new Set(); room.roundWinner = null; room.callNo = 0;
  for (const p of room.players) { p.card = makeCard(); p.daubs = new Set(); p.frozenUntil = 0; }
  room.status = 'playing';
  kit.addLog(room, { kind: 'round', text: `Round ${room.round}: ${PATTERNS[room.pattern].name} — ${PATTERNS[room.pattern].desc}` });
  kit.broadcastRaw(room, { type: 'roundStart', round: room.round, pattern: room.pattern, info: PATTERNS[room.pattern] });
  const lead = process.env.BINGO_FAST ? 50 : 3500;
  room.nextCallAt = Date.now() + lead;
  room.timers.call = setTimeout(() => callNext(room), lead);
  kit.broadcast(room);
}

function callNext(room) {
  if (room.status !== 'playing') return;
  if (!room.bag.length) {
    kit.addLog(room, { kind: 'info', text: 'The sea is empty — nobody claimed. Round over!' });
    return endRound(room, null);
  }
  const n = room.bag.pop();
  room.called.push(n); room.callNo++;
  const gold = Math.random() < 0.12;
  if (gold) room.golden.add(n);
  room.nextCallAt = Date.now() + callMs(room);
  kit.broadcastRaw(room, { type: 'call', n, label: label(n), gold });
  kit.broadcast(room);
  for (const b of room.players.filter((p) => p.bot)) botThink(room, b, n);
  room.timers.call = setTimeout(() => callNext(room), callMs(room));
}

function claim(room, p, ws) {
  if (room.status !== 'playing') return;
  if (p.frozenUntil > Date.now()) return kit.send(ws, { type: 'error', msg: 'Still frozen from a false claim!' });
  if (need(p, room.pattern) === 0) return endRound(room, p);
  p.frozenUntil = Date.now() + FREEZE_MS;
  p.score -= FALSE_PENALTY;
  kit.addLog(room, { kind: 'false', pid: p.id, text: `🙈 ${p.name} shouted CORAL too early! −${FALSE_PENALTY} and frozen.` });
  kit.broadcastRaw(room, { type: 'falseClaim', pid: p.id });
  kit.broadcast(room);
}

function endRound(room, winner) {
  kit.clearTimers(room);
  if (winner) {
    winner.score += WIN_POINTS;
    room.roundWinner = winner.id;
    kit.addLog(room, { kind: 'win', pid: winner.id, text: `🎉 ${winner.name} shouts CORAL! and wins round ${room.round} (+${WIN_POINTS})` });
    kit.broadcastRaw(room, { type: 'coral', pid: winner.id, card: winner.card, daubs: [...winner.daubs], pattern: room.pattern });
  }
  if (room.round >= room.maxRounds) {
    room.status = 'ended';
    const best = Math.max(...room.players.map((x) => x.score));
    room.winnerIds = room.players.filter((x) => x.score === best).map((x) => x.id);
    kit.report(room, kit.placesByScore(room.players), `${room.maxRounds} round${room.maxRounds === 1 ? "" : "s"}`);
    kit.addLog(room, { kind: 'win', text: `👑 ${room.players.filter((x) => room.winnerIds.includes(x.id)).map((x) => x.name).join(' & ')} wins Reef Bingo with ${best}!` });
  } else {
    room.status = 'roundEnd';
    room.timers.next = setTimeout(() => { if (room.status === 'roundEnd') startRound(room); }, process.env.BINGO_FAST ? 200 : 12000);
  }
  kit.broadcast(room);
}

// bots daub with human-ish delays and sometimes slip
function botThink(room, b, n) {
  if (!b.card.includes(n)) return;
  const fast = process.env.BINGO_FAST;
  room.timers['b' + b.id + n] = setTimeout(() => {
    if (room.status !== 'playing') return;
    b.daubs.add(n);
    if (room.golden.has(n)) { b.score += GOLD_POINTS; b.golds++; }
    if (need(b, room.pattern) === 0) room.timers['c' + b.id] = setTimeout(() => claim(room, b), fast ? 10 : 700 + Math.random() * 2200);
    kit.broadcast(room);
  }, fast ? 5 : 600 + Math.random() * 2400);
}

module.exports = kit.module;
