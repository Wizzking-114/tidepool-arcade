// Wordreef — game module for the arcade hub: rooms, turns, word checking and scoring.
'use strict';
const cleanUid = (u, fallback) => (typeof u === 'string' && /^[a-z0-9]{6,40}$/i.test(u) ? u : fallback);
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Rules = require('./shared/rules');
const { findBestMove, getIndex } = require('./hint');

let hub = null; // set by init(): { newCode(), register(code, game, getInfo), unregister(code), avatars }

// ---------- dictionary ----------
const DICT = new Set();
for (const w of fs.readFileSync(require('word-list'), 'utf8').split('\n')) {
  const t = w.trim().toUpperCase();
  if (t.length >= 2 && t.length <= Rules.SIZE && /^[A-Z]+$/.test(t)) DICT.add(t);
}
console.log(`Dictionary: ${DICT.size} words`);
setImmediate(() => getIndex(DICT)); // warm the hint index

// ---------- rooms ----------
const rooms = new Map();
const COLORS = ['#ff7a8a', '#4fd1c5', '#f6c453', '#9f7aea', '#63b3ed', '#f6ad55', '#68d391', '#f687b3'];
const AVATARS = ['🐠', '🐙', '🐢', '🦀', '🐡', '🦑', '🐬', '🦞'];

function leaderboardPlaces(players) {
  const sorted = players.slice().sort((a, b) => b.score - a.score);
  let place = 0, last = null;
  return sorted.map((p, i) => { if (p.score !== last) { place = i + 1; last = p.score; } return { uid: p.uid, name: p.name, avatar: p.avatar, bot: !!p.bot, place, score: p.score }; });
}

function newCode() { return hub.newCode(); }

function roomInfo(room) {
  const host = room.players.find((p) => p.id === room.hostId);
  return {
    game: 'wordreef', code: room.code, status: room.status, players: room.players.filter((p) => p.connected).length,
    max: Rules.MAX_PLAYERS, host: host ? host.name : null, mode: room.mode === 'boss' ? 'Boss Raid' : 'Versus',
  };
}

function createRoom() {
  const room = {
    code: newCode(), players: [], spectators: new Set(), hostId: null, status: 'lobby',
    board: Rules.emptyBoard(), bag: [], turn: 0, round: 1, tide: null, turnEndsAt: 0, timer: null,
    log: [], scoreless: 0, lastMove: null, moveNo: 0, winnerIds: [], created: Date.now(), chests: [], wildSeq: 0, mode: 'versus', bossKind: 'kraken', bossWins: new Set(), boss: null, result: null,
  };
  rooms.set(room.code, room);
  hub.register(room.code, 'wordreef', () => roomInfo(room));
  return room;
}

function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

function publicState(room, forPid) {
  const me = room.players.find((p) => p.id === forPid);
  return {
    type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId,
    you: forPid, spectator: !me,
    players: room.players.map((p) => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar, score: p.score, rackCount: p.rack.length, connected: p.connected, streak: p.streak, lastGain: p.lastGain, powers: p.powers || [], riptide: !!p.riptide,
      skin: p.skin || null, hints: p.hints ?? Rules.HINTS, surrendered: !!p.surrendered,
      bountyDone: (p.bounties || []).filter((b) => b.done).length, bountyCount: (p.bounties || []).length,
      bounties: room.status === 'ended' ? p.bounties || [] : undefined, damage: p.stats ? p.stats.damage || 0 : 0 })),
    chests: room.chests, inks: room.inks || [], premiums: room.premiums || Rules.PREMIUMS, event: room.event || null, awards: room.status === 'ended' ? room.awards || [] : [],
    myBounties: me ? me.bounties || [] : [],
    mode: room.mode, bossKind: room.bossKind, bossWins: [...room.bossWins], result: room.result, maxRounds: room.mode === 'boss' ? Rules.BOSS_ROUNDS : Rules.MAX_ROUNDS,
    boss: room.boss ? { kind: room.boss.kind, name: room.boss.name, icon: room.boss.icon, hp: room.boss.hp, maxHp: room.boss.maxHp, blinded: room.boss.blinded, attackIn: Math.max(0, room.boss.nextAttackRound - room.round) } : null,
    rack: me ? me.rack : [],
    board: room.board, bagCount: room.bag.length, turnPid: room.status === 'playing' ? room.players[room.turn]?.id : null,
    round: room.round, tide: room.tide, turnEndsAt: room.turnEndsAt, turnSeconds: Rules.TURN_SECONDS,
    log: room.log.slice(-40), lastMove: room.lastMove, moveNo: room.moveNo, winnerIds: room.winnerIds,
  };
}

function broadcast(room) {
  for (const p of room.players) if (p.ws) send(p.ws, publicState(room, p.id));
  for (const s of room.spectators) send(s, publicState(room, s.pid));
}
function broadcastRaw(room, msg, exceptWs) {
  for (const p of room.players) if (p.ws && p.ws !== exceptWs) send(p.ws, msg);
  for (const s of room.spectators) if (s !== exceptWs) send(s, msg);
}

function addLog(room, entry) { room.log.push({ t: Date.now(), ...entry }); }

function draw(room, player) {
  while (player.rack.length < Rules.RACK_SIZE && room.bag.length) player.rack.push(room.bag.pop());
}

function pickTide(room) {
  let t;
  do { t = Rules.TIDE_POOL[Math.floor(Math.random() * Rules.TIDE_POOL.length)]; } while (t === room.tide);
  room.tide = t;
}

function spawnChests(room, n, force) {
  const S = Rules.SIZE, b = room.board;
  const empty = b.every((row) => row.every((x) => !x));
  const cands = [];
  for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) {
    if (b[r][c] || room.chests.some((ch) => ch.r === r && ch.c === c)) continue;
    let d;
    if (empty) d = Math.max(Math.abs(r - Rules.CENTER), Math.abs(c - Rules.CENTER));
    else {
      d = 99;
      for (let rr = Math.max(0, r - 4); rr <= Math.min(S - 1, r + 4); rr++)
        for (let cc = Math.max(0, c - 4); cc <= Math.min(S - 1, c + 4); cc++)
          if (b[rr][cc]) d = Math.min(d, Math.max(Math.abs(rr - r), Math.abs(cc - c)));
    }
    if (empty ? d >= 2 && d <= 4 : d >= 2 && d <= 3) cands.push({ r, c });
  }
  Rules.shuffle(cands);
  let added = 0;
  while (added < n && (force || room.chests.length < Rules.MAX_CHESTS) && cands.length) { room.chests.push({ ...cands.pop(), tier: rollTier(force) }); added++; }
  return added;
}

function rollTier(rich) {
  const x = Math.random() * 100;
  if (rich) return x < 10 ? 'legendary' : x < 40 ? 'gold' : 'silver'; // Treasure Rush chests are richer
  return x < 4 ? 'legendary' : x < 17 ? 'gold' : x < 45 ? 'silver' : 'bronze';
}

function givePower(player) {
  const keys = Object.keys(Rules.POWERS);
  const k = keys[Math.floor(Math.random() * keys.length)];
  if (player.powers.length >= Rules.MAX_POWERS) return null;
  player.powers.push(k);
  return k;
}

// returns { tier, points, powers:[], skin, label }
function openChest(room, player, tier = 'bronze') {
  const rnd = (a) => a[Math.floor(Math.random() * a.length)];
  const out = { tier, points: 0, powers: [], skin: null };
  if (tier === 'bronze') {
    if (Math.random() < 0.3) { const k = givePower(player); if (k) out.powers.push(k); else out.points = 10; }
    else out.points = rnd([6, 8, 10, 12]);
  } else if (tier === 'silver') {
    if (Math.random() < 0.5) { const k = givePower(player); if (k) out.powers.push(k); else out.points = 15; }
    else out.points = rnd([15, 18, 20]);
  } else if (tier === 'gold') {
    out.points = 25;
    const k = givePower(player); if (k) out.powers.push(k); else out.points += 10;
  } else {
    out.points = 40;
    for (let i = 0; i < 2; i++) { const k = givePower(player); if (k) out.powers.push(k); else out.points += 10; }
    out.skin = 'gold'; player.skin = 'gold';
  }
  const T = Rules.CHEST_TIERS[tier].name;
  const parts = [];
  if (out.points) parts.push('+' + out.points);
  for (const k of out.powers) parts.push(Rules.POWERS[k].icon + ' ' + Rules.POWERS[k].name);
  if (out.skin) parts.push('✨ Golden shells');
  out.label = `${T} chest: ${parts.join(', ')}`;
  return out;
}

// empty cells within dmin..dmax (Chebyshev) of placed tiles, avoiding chests / inks / event squares
function nearCells(room, dmin, dmax) {
  const S = Rules.SIZE, b = room.board, taken = new Set([...room.chests, ...(room.inks || []), ...((room.event && room.event.cells) || [])].map((q) => q.r + ',' + q.c));
  const out = [];
  const empty = b.every((row) => row.every((x) => !x)); // nothing played yet: measure from the Heart instead
  for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) {
    if (b[r][c] || taken.has(r + ',' + c)) continue;
    let d = 99;
    if (empty) d = Math.max(Math.abs(r - Rules.CENTER), Math.abs(c - Rules.CENTER));
    else for (let rr = Math.max(0, r - dmax); rr <= Math.min(S - 1, r + dmax); rr++)
      for (let cc = Math.max(0, c - dmax); cc <= Math.min(S - 1, c + dmax); cc++)
        if (b[rr][cc]) d = Math.min(d, Math.max(Math.abs(rr - r), Math.abs(cc - c)));
    if (d >= Math.max(1, dmin) && d <= dmax) out.push({ r, c });
  }
  return Rules.shuffle(out);
}

// ---------- reef events ----------
function startEvent(room, forced) {
  const kinds = Object.keys(Rules.EVENTS).filter((k) => k !== room.lastEventKind);
  const kind = forced || kinds[Math.floor(Math.random() * kinds.length)];
  const info = Rules.EVENTS[kind];
  room.lastEventKind = kind;
  room.event = { kind, name: info.name, icon: info.icon, desc: info.desc, round: room.round, cells: [] };
  if (kind === 'sharks') room.event.cells = nearCells(room, 1, 2).slice(0, 4);
  else if (kind === 'jelly') room.event.cells = nearCells(room, 1, 3).slice(0, 4);
  else if (kind === 'treasure') spawnChests(room, 3, true);
  else if (kind === 'tsunami') {
    const S = Rules.SIZE, types = [], spots = [];
    for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) {
      const t = room.premiums[r][c];
      if (room.board[r][c] || t === 'S') continue;
      if (t) types.push(t);
      room.premiums[r][c] = null;
      spots.push({ r, c });
    }
    Rules.shuffle(spots);
    types.forEach((t, i) => { const q = spots[i]; room.premiums[q.r][q.c] = t; });
  } else if (kind === 'turtle') {
    for (const pl of room.players) {
      const k = givePower(pl);
      if (!k) pl.score += 10;
    }
  }
  addLog(room, { kind: 'event', text: `${info.icon} REEF EVENT — ${info.name}! ${info.desc}` });
  broadcastRaw(room, { type: 'event', kind, name: info.name, icon: info.icon, desc: info.desc });
}

function awardChampion(room) {
  const rb = room.roundBest;
  room.roundBest = null;
  if (!rb) return;
  const pl = room.players.find((x) => x.id === rb.pid);
  if (!pl) return;
  pl.score += Rules.CHAMPION_BONUS;
  pl.stats.champs++;
  addLog(room, { kind: 'champ', pid: pl.id, text: `👑 Round champion: ${pl.name} with ${rb.word} (+${Rules.CHAMPION_BONUS})` });
  broadcastRaw(room, { type: 'champion', pid: pl.id, word: rb.word, points: Rules.CHAMPION_BONUS });
}

function computeAwards(room) {
  const ps = room.players, aw = [];
  const top = (fn) => ps.reduce((a, b) => (fn(b) > fn(a) ? b : a), ps[0]);
  if (room.mode === 'boss') {
    const mvp = top((x) => x.stats.damage || 0);
    if (mvp && mvp.stats.damage > 0) aw.push({ icon: '⚔️', title: 'MVP', pid: mvp.id, detail: `${mvp.stats.damage} damage to ${room.boss ? room.boss.name : 'the boss'}` });
  }
  const bw = top((x) => x.stats.bestWord.score);
  if (bw && bw.stats.bestWord.score > 0) aw.push({ icon: '📜', title: 'Best Word', pid: bw.id, detail: `${bw.stats.bestWord.word} — ${bw.stats.bestWord.score} pts` });
  const bt = top((x) => x.stats.bestTurn);
  if (bt && bt.stats.bestTurn > 0) aw.push({ icon: '💥', title: 'Biggest Turn', pid: bt.id, detail: `${bt.stats.bestTurn} points in one go` });
  const sh = top((x) => x.stats.bites);
  if (sh && sh.stats.bites > 0) aw.push({ icon: '🦈', title: 'Top Shark', pid: sh.id, detail: room.mode === 'boss' ? `${sh.stats.bites} shark${sh.stats.bites > 1 ? 's' : ''} sent at the boss` : `${sh.stats.bites} shell${sh.stats.bites > 1 ? 's' : ''} stolen` });
  const bh = top((x) => (x.bounties || []).filter((q) => q.done).length);
  const bhn = (bh.bounties || []).filter((q) => q.done).length;
  if (bh && bhn > 0) aw.push({ icon: '🎯', title: 'Bounty Hunter', pid: bh.id, detail: `${bhn} secret bount${bhn > 1 ? 'ies' : 'y'}` });
  const ch = top((x) => x.stats.champs);
  if (ch && ch.stats.champs > 0) aw.push({ icon: '👑', title: 'Reef Royalty', pid: ch.id, detail: `${ch.stats.champs} round crown${ch.stats.champs > 1 ? 's' : ''}` });
  return aw;
}

function armTimer(room) {
  clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    const p = room.players[room.turn];
    if (!p || room.status !== 'playing') return;
    addLog(room, { kind: 'pass', pid: p.id, text: `${p.name} ran out of time.` });
    p.streak = 0; p.lastGain = null;
    endTurn(room, false);
  }, Math.max(0, room.turnEndsAt - Date.now()) + 300);
}

// ---------- secret bounties ----------
const BOUNTIES = [
  { id: 'rare', text: 'Play a word with a Z, Q, X or J', pts: 20, check: (c) => c.words.some((w) => /[ZQXJ]/.test(w)) },
  { id: 'kraken', text: 'Put a shell on a Kraken (3W) square', pts: 20, check: (c) => c.premiums.includes('K') },
  { id: 'coral', text: 'Put a shell on a Coral (3L) square', pts: 12, check: (c) => c.premiums.includes('C') },
  { id: 'five', text: 'Play a word of 5+ letters', pts: 15, check: (c) => c.words.some((w) => w.length >= 5) },
  { id: 'seven', text: 'Play a word of 7+ letters', pts: 35, check: (c) => c.words.some((w) => w.length >= 7) },
  { id: 'ing', text: 'Play a word ending in -ING', pts: 25, check: (c) => c.words.some((w) => w.length > 4 && w.endsWith('ING')) },
  { id: 'ed', text: 'Play a word ending in -ED', pts: 12, check: (c) => c.words.some((w) => w.length > 3 && w.endsWith('ED')) },
  { id: 'big', text: 'Score 30+ points in one turn', pts: 20, check: (c) => c.total >= 30 },
  { id: 'multi', text: 'Make 3+ words in one turn', pts: 20, check: (c) => c.words.length >= 3 },
  { id: 'chest', text: 'Open a treasure chest', pts: 12, check: (c) => c.chests > 0 },
  { id: 'tide2', text: 'Play the tide letter twice in one turn', pts: 18, check: (c) => c.tideCount >= 2 },
  { id: 'current', text: 'Score 3 turns in a row (Current ×3)', pts: 20, check: (c) => c.streak >= 3 },
  { id: 'double', text: 'Play a word with a double letter (LL, OO, EE…)', pts: 12, check: (c) => c.words.some((w) => /(.)\1/.test(w)) },
  { id: 'heavy', text: 'Use 5+ shells in one turn', pts: 18, check: (c) => c.used >= 5 },
  { id: 'shark', text: 'Land a Shark Bite on a rival', pts: 15, event: 'shark' },
  { id: 'ink', text: 'Ink a square to block the others', pts: 10, event: 'ink' },
];
const BOUNTY_BY_ID = Object.fromEntries(BOUNTIES.map((b) => [b.id, b]));

function dealBounties(player) {
  let picks;
  do { picks = Rules.shuffle(BOUNTIES.slice()).slice(0, 2); } while (picks.every((b) => b.event)); // at least one word bounty
  player.bounties = picks.map((b) => ({ id: b.id, text: b.text, pts: b.pts, done: false }));
}

function checkBounties(room, player, ctx, eventName) {
  for (const b of player.bounties || []) {
    if (b.done) continue;
    const def = BOUNTY_BY_ID[b.id];
    const hit = eventName ? def.event === eventName : def.check && ctx && def.check(ctx);
    if (!hit) continue;
    b.done = true;
    send(player.ws, { type: 'bounty', text: b.text, pts: b.pts });
    broadcastRaw(room, { type: 'bountyOther', pid: player.id }, player.ws);
    addLog(room, { kind: 'bounty', pid: player.id, text: `🎯 ${player.name} completed a secret bounty!` });
  }
}

// ---------- Boss Raid ----------
function bossUnlocked(room, kind) {
  const def = Rules.BOSSES[kind];
  return !!def && (!def.unlock || room.bossWins.has(def.unlock) || !!process.env.WORDREEF_DEV);
}

function startBoss(room) {
  const def = Rules.BOSSES[room.bossKind];
  const max = Number(process.env.WORDREEF_BOSSHP) || Rules.bossMaxHp(room.bossKind, room.players.length);
  room.boss = { kind: room.bossKind, name: def.name, icon: def.icon, hp: max, maxHp: max, blinded: false, nextAttackRound: 1 + def.every };
  addLog(room, { kind: 'event', text: `${def.icon} ${def.name} rises from the deep with ${max} HP! Beat it within ${Rules.BOSS_ROUNDS} rounds.` });
}

// returns true if the boss died (game finished)
function damageBoss(room, player, dmg, source) {
  const b = room.boss;
  if (!b || dmg <= 0) return false;
  b.hp = Math.max(0, b.hp - dmg);
  player.stats.damage = (player.stats.damage || 0) + dmg;
  broadcastRaw(room, { type: 'bossHit', pid: player.id, dmg, source, hp: b.hp, maxHp: b.maxHp });
  if (b.hp === 0) { finishGame(room, null, 'victory'); return true; }
  return false;
}

function bossTurn(room) {
  const b = room.boss, def = Rules.BOSSES[b.kind];
  room.inks = (room.inks || []).filter((k) => k.by !== 'boss');
  if (room.round < b.nextAttackRound) return;
  b.nextAttackRound = room.round + def.every;
  if (b.blinded) {
    b.blinded = false;
    addLog(room, { kind: 'event', text: `😵 ${b.name} is blinded by ink and misses its attack!` });
    broadcastRaw(room, { type: 'bossAttack', attack: 'blinded', name: 'Blinded!', icon: '😵', desc: `${b.name} can't see and misses its turn.` });
    return;
  }
  for (let n = 0; n < def.strikes; n++) {
    let pool = def.attacks.slice();
    if (b.hp > b.maxHp * 0.85) pool = pool.filter((a) => a !== 'heal');
    const atk = pool[Math.floor(Math.random() * pool.length)];
    const info = Rules.BOSS_ATTACKS[atk];
    const holder = room.players.find((x) => (x.powers || []).includes('shield'));
    if (holder) {
      holder.powers.splice(holder.powers.indexOf('shield'), 1);
      addLog(room, { kind: 'event', text: `🪸 ${holder.name}'s Coral Shield blocks ${b.name}'s ${info.name}!` });
      broadcastRaw(room, { type: 'bossAttack', attack: atk, name: info.name, icon: info.icon, desc: `Blocked by ${holder.name}'s 🪸 Coral Shield!`, blocked: true, by: holder.id });
      continue;
    }
    let detail = info.desc, extra = {};
    if (atk === 'slam') {
      const cells = nearCells(room, 1, 2).slice(0, 3);
      for (const q of cells) room.inks.push({ r: q.r, c: q.c, by: 'boss' });
      extra.cells = cells;
    } else if (atk === 'whirl') {
      const victims = room.players.filter((x) => x.rack.length);
      if (victims.length) {
        const v = victims[Math.floor(Math.random() * victims.length)];
        const tile = v.rack.splice(Math.floor(Math.random() * v.rack.length), 1)[0];
        room.bag.push(tile); Rules.shuffle(room.bag);
        send(v.ws, { type: 'bitten', by: 'boss', letter: tile.blank ? '✦' : tile.letter });
        detail = `Dragged a shell away from ${v.name}!`; extra.target = v.id;
      }
    } else if (atk === 'sharks') {
      room.event = { kind: 'sharks', name: 'Shark Swarm', icon: '🦈', desc: info.desc, round: room.round, cells: nearCells(room, 1, 2).slice(0, 4) };
    } else if (atk === 'heal') {
      const amt = Math.round(b.maxHp * 0.08);
      b.hp = Math.min(b.maxHp, b.hp + amt);
      detail = `Heals ${amt} HP!`; extra.heal = amt;
    }
    addLog(room, { kind: 'event', text: `${b.icon} ${b.name} uses ${info.icon} ${info.name}! ${detail}` });
    broadcastRaw(room, { type: 'bossAttack', attack: atk, name: info.name, icon: info.icon, desc: detail, ...extra });
  }
}

function startGame(room) {
  room.status = 'playing';
  room.board = Rules.emptyBoard();
  room.bag = Rules.makeBag(room.players.length);
  room.log = []; room.scoreless = 0; room.lastMove = null; room.moveNo = 0; room.round = 1; room.winnerIds = [];
  Rules.shuffle(room.players);
  const powerKeys = Object.keys(Rules.POWERS);
  for (const p of room.players) {
    p.rack = []; p.score = 0; p.streak = 0; p.lastGain = null; p.riptide = false;
    p.hints = Rules.HINTS; p.surrendered = false;
    p.powers = [powerKeys[Math.floor(Math.random() * powerKeys.length)]]; // everyone starts with one power-up
    dealBounties(p);
    draw(room, p);
  }
  room.chests = []; room.inks = []; room.event = null; room.lastEventKind = null; room.roundBest = null; room.awards = [];
  room.premiums = Rules.PREMIUMS.map((row) => row.slice());
  for (const pl of room.players) { pl.skin = null; pl.stats = { bestWord: { word: '', score: 0 }, bestTurn: 0, bites: 0, champs: 0, damage: 0 }; }
  room.boss = null; room.result = null; room.pendingEnd = null;
  if (room.mode === 'boss') startBoss(room);
  if (process.env.WORDREEF_DEV) { // test hook: chest beside the Heart + starter powers
    room.chests.push({ r: 7, c: 8, tier: process.env.WORDREEF_DEV === 'legendary' ? 'legendary' : 'gold' });
    room.players.forEach((p, i) => (p.powers = i === 0 ? ['shark', 'ink'] : ['shield', 'shark']));
    room.players[0].bounties = ['ink', 'shark'].map((id) => ({ id, text: BOUNTY_BY_ID[id].text, pts: BOUNTY_BY_ID[id].pts, done: false }));
  }
  spawnChests(room, 2);
  room.turn = 0;
  pickTide(room);
  addLog(room, { kind: 'info', text: `The reef opens! Tide letter is ${room.tide} — it scores double this round.` });
  beginTurn(room);
}

function beginTurn(room) {
  clearTimeout(room.timer);
  // skip disconnected players (unless nobody is connected)
  const active = (p) => p.connected && !p.surrendered;
  if (room.players.some(active)) {
    let guard = 0;
    while (!active(room.players[room.turn]) && guard++ < room.players.length) advanceIndex(room);
  }
  const cur = room.players[room.turn];
  if (room.inks && room.inks.length) {
    const before = room.inks.length;
    room.inks = room.inks.filter((k) => k.by !== cur.id);
    if (room.inks.length < before) addLog(room, { kind: 'info', text: '🐙 The ink washes away.' });
  }
  room.turnEndsAt = Date.now() + Rules.TURN_SECONDS * 1000;
  armTimer(room);
}

function advanceIndex(room) {
  room.turn = (room.turn + 1) % room.players.length;
  if (room.turn === 0) {
    awardChampion(room);
    room.round++;
    pickTide(room);
    addLog(room, { kind: 'info', text: `Round ${room.round}: the tide turns — ${room.tide} now scores double.` });
    if (spawnChests(room, 1)) addLog(room, { kind: 'info', text: '🎁 A treasure chest washed up on the reef!' });
    if (room.event && (room.event.kind === 'sharks' || room.event.kind === 'jelly')) addLog(room, { kind: 'info', text: `${room.event.icon} ${room.event.name} is over.` });
    room.event = null;
    if (room.mode === 'boss' && room.boss) {
      if (room.round > Rules.BOSS_ROUNDS) room.pendingEnd = 'defeat';
      else bossTurn(room);
    } else if (room.round > Rules.MAX_ROUNDS) room.pendingEnd = 'rounds';
    else if (room.round % Rules.EVENT_EVERY === 0 || process.env.WORDREEF_EVENT) startEvent(room, process.env.WORDREEF_EVENT);
  }
}

function endTurn(room, scored) {
  room.scoreless = scored ? 0 : room.scoreless + 1;
  if (room.scoreless >= Math.max(4, room.players.length * 2)) return finishGame(room, null, room.mode === 'boss' ? 'defeat' : undefined);
  advanceIndex(room);
  if (room.pendingEnd) { const r = room.pendingEnd; room.pendingEnd = null; return finishGame(room, null, r); }
  beginTurn(room);
  if (room.pendingEnd) { const r = room.pendingEnd; room.pendingEnd = null; return finishGame(room, null, r); }
  broadcast(room);
}

function finishGame(room, finisher, result) {
  clearTimeout(room.timer);
  room.status = 'ended';
  if (room.mode === 'boss' && room.boss) {
    const b = room.boss;
    room.result = b.hp <= 0 ? 'victory' : result || 'defeat';
    awardChampion(room);
    for (const p of room.players) {
      const pts = (p.bounties || []).filter((q) => q.done).reduce((a, q) => a + q.pts, 0);
      if (pts) { p.score += pts; addLog(room, { kind: 'bounty', pid: p.id, text: `🎯 ${p.name}'s bounties pay out +${pts}!` }); }
    }
    room.awards = computeAwards(room);
    if (room.result === 'victory') {
      room.bossWins.add(b.kind);
      if (hub.report) hub.report('wordreef', room.players.map((p) => ({ uid: p.uid, name: p.name, avatar: p.avatar, place: 1, won: true, score: p.score })), `Beat ${b.name}`);
      room.winnerIds = room.players.map((p) => p.id);
      addLog(room, { kind: 'win', text: `🏆 The divers defeated ${b.name} in round ${room.round}!` });
      const next = Object.entries(Rules.BOSSES).find(([, d]) => d.unlock === b.kind);
      if (next) addLog(room, { kind: 'info', text: `🔓 ${next[1].icon} ${next[1].name} is now unlocked!` });
    } else {
      room.winnerIds = [];
      if (hub.report) hub.report('wordreef', room.players.map((p) => ({ uid: p.uid, name: p.name, avatar: p.avatar, won: false, score: p.score })), `Lost to ${b.name}`);
      addLog(room, { kind: 'win', text: `💀 ${b.name} wins… it still had ${b.hp} HP.` });
    }
    broadcast(room);
    return;
  }
  let pool = 0;
  for (const p of room.players) {
    const left = p.rack.reduce((s, t) => s + t.value, 0);
    p.score -= left; pool += left;
  }
  awardChampion(room);
  for (const p of room.players) {
    const pts = (p.bounties || []).filter((b) => b.done).reduce((a, b) => a + b.pts, 0);
    p.bountyPts = pts;
    if (pts) { p.score += pts; addLog(room, { kind: 'bounty', pid: p.id, text: `🎯 ${p.name}'s bounties pay out +${pts}!` }); }
  }
  if (result === 'surrender') {
    addLog(room, { kind: 'info', text: 'Everyone else surrendered!' });
  } else if (result === 'rounds') {
    addLog(room, { kind: 'info', text: `${Rules.MAX_ROUNDS} rounds done — the tide goes out!` });
  } else if (finisher) {
    finisher.score += pool;
    addLog(room, { kind: 'info', text: `${finisher.name} emptied their shells and collects +${pool} from the others!` });
  } else {
    addLog(room, { kind: 'info', text: 'The reef went quiet — no one could score. Game over.' });
  }
  room.awards = computeAwards(room);
  const alive = room.players.filter((p) => !p.surrendered);
  const contenders = alive.length ? alive : room.players;
  const best = Math.max(...contenders.map((p) => p.score));
  room.winnerIds = contenders.filter((p) => p.score === best).map((p) => p.id);
  if (hub.report) {
    const places = leaderboardPlaces(contenders);
    const out = room.players.filter((p) => !contenders.includes(p));
    out.forEach((p) => places.push({ uid: p.uid, name: p.name, avatar: p.avatar, bot: !!p.bot, place: contenders.length + 1, score: p.score }));
    hub.report('wordreef', places, 'Versus');
  }
  addLog(room, { kind: 'win', text: `🏆 ${room.players.filter((p) => room.winnerIds.includes(p.id)).map((p) => p.name).join(' & ')} wins with ${best}!` });
  broadcast(room);
}

// ---------- actions ----------
function moveOpts(room, player) {
  return { tide: room.tide, chests: room.chests, riptide: player.riptide, blocked: room.inks || [], premiums: room.premiums, jelly: room.event && room.event.kind === 'jelly' ? room.event.cells : [], sharks: room.event && room.event.kind === 'sharks' ? room.event.cells : [] };
}

function handleHint(room, player, ws) {
  if ((player.hints ?? 0) <= 0) return send(ws, { type: 'error', msg: 'No hints left this game.' });
  const mv = findBestMove(room.board, player.rack, moveOpts(room, player), DICT);
  if (!mv) return send(ws, { type: 'toast', msg: '🤔 No word fits — try swapping shells. (Hint not used.)' });
  player.hints--;
  addLog(room, { kind: 'info', pid: player.id, text: `💡 ${player.name} used a hint.` });
  send(ws, { type: 'hint', placements: mv.placements, words: mv.words, total: mv.total, left: player.hints });
  broadcast(room);
}

function handleSurrender(room, player) {
  player.surrendered = true; player.streak = 0;
  addLog(room, { kind: 'pass', pid: player.id, text: `🏳️ ${player.name} surrendered.` });
  if (room.mode === 'boss') return finishGame(room, null, 'defeat');
  const left = room.players.filter((p) => !p.surrendered);
  if (left.length <= 1) return finishGame(room, null, 'surrender');
  if (room.players[room.turn] === player) return endTurn(room, false);
  broadcast(room);
}

function handlePlay(room, player, msg, ws) {
  const list = Array.isArray(msg.placements) ? msg.placements.slice(0, 12) : [];
  const used = new Set();
  const placements = [];
  for (const pl of list) {
    const tile = player.rack.find((t) => t.id === pl.tileId);
    if (!tile || used.has(tile.id)) return send(ws, { type: 'error', msg: 'That shell is not on your rack.' });
    used.add(tile.id);
    const letter = tile.blank ? String(pl.letter || '').toUpperCase() : tile.letter;
    placements.push({ r: pl.r | 0, c: pl.c | 0, letter, value: tile.value, blank: tile.blank, id: tile.id });
  }
  const res = Rules.analyzeMove(room.board, placements, moveOpts(room, player));
  if (res.error) return send(ws, { type: 'error', msg: res.error });
  const bad = res.words.filter((w) => !DICT.has(w.word)).map((w) => w.word);
  if (bad.length) return send(ws, { type: 'error', msg: `Not in the word list: ${bad.join(', ')}`, badWords: bad });

  for (const p of placements) room.board[p.r][p.c] = { letter: p.letter, value: p.value, blank: p.blank, by: player.id };
  player.rack = player.rack.filter((t) => !used.has(t.id));
  player.streak++;
  const cur = Rules.currentBonus(player.streak);
  const bonuses = res.bonuses.slice();
  let total = res.total;
  if (cur) { bonuses.push({ name: `Current ×${player.streak}`, points: cur }); total += cur; }
  player.riptide = false;
  const treasures = [];
  for (const ch of res.chestsHit) {
    room.chests = room.chests.filter((x) => !(x.r === ch.r && x.c === ch.c));
    const t = openChest(room, player, ch.tier);
    treasures.push({ ...t, r: ch.r, c: ch.c });
    total += t.points;
    bonuses.push({ name: t.label, points: t.points });
  }
  player.score += total;
  // stats + round champion (longest word this round)
  for (const w of res.words) {
    if (w.score > player.stats.bestWord.score) player.stats.bestWord = { word: w.word, score: w.score };
    if (!room.roundBest || w.word.length > room.roundBest.len) room.roundBest = { pid: player.id, word: w.word, len: w.word.length };
  }
  player.stats.bestTurn = Math.max(player.stats.bestTurn, total);
  player.lastGain = total;
  draw(room, player);
  checkBounties(room, player, {
    words: res.words.map((w) => w.word), total, used: placements.length, streak: player.streak, chests: res.chestsHit.length,
    premiums: placements.map((q) => room.premiums[q.r][q.c]).filter(Boolean),
    tideCount: placements.filter((q) => !q.blank && q.letter === room.tide).length,
  });
  room.moveNo++;
  room.lastMove = { moveNo: room.moveNo, pid: player.id, cells: placements.map((p) => ({ r: p.r, c: p.c })), words: res.words.map((w) => ({ word: w.word, score: w.score })), bonuses, total, treasures };
  addLog(room, { kind: 'play', pid: player.id, text: `${player.name} played ${res.words.map((w) => w.word).join(', ')} for ${total}`, bonuses: bonuses.map((b) => b.name) });
  broadcastRaw(room, { type: 'preview', pid: player.id, cells: [] });
  if (room.mode === 'boss' && room.boss) {
    const dmg = Math.max(0, total + Rules.lengthDamage(res.words));
    room.lastMove.damage = dmg;
    if (damageBoss(room, player, dmg, 'word')) return;
  }

  if (player.rack.length === 0 && room.bag.length === 0) return finishGame(room, player);
  endTurn(room, true);
}

function handleSwap(room, player, msg, ws) {
  const ids = Array.isArray(msg.tileIds) ? msg.tileIds : [];
  const tiles = player.rack.filter((t) => ids.includes(t.id));
  if (!tiles.length) return send(ws, { type: 'error', msg: 'Pick shells to swap.' });
  if (room.bag.length < tiles.length) return send(ws, { type: 'error', msg: `Only ${room.bag.length} shells left in the sea.` });
  player.rack = player.rack.filter((t) => !ids.includes(t.id));
  draw(room, player);
  room.bag.push(...tiles);
  Rules.shuffle(room.bag);
  player.streak = 0; player.lastGain = null;
  addLog(room, { kind: 'swap', pid: player.id, text: `${player.name} swapped ${tiles.length} shell${tiles.length > 1 ? 's' : ''}.` });
  endTurn(room, false);
}

function handlePass(room, player) {
  player.streak = 0; player.lastGain = null;
  addLog(room, { kind: 'pass', pid: player.id, text: `${player.name} passed.` });
  endTurn(room, false);
}

// ---------- sockets ----------
function handleConnection(ws) {
  ws.room = null; ws.pid = null;
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const room = ws.room;
    const player = room && room.players.find((p) => p.id === ws.pid);

    switch (msg.type) {
      case 'create':
      case 'join': {
        let r;
        if (msg.type === 'create') r = createRoom();
        else {
          r = rooms.get(String(msg.code || '').toUpperCase());
          if (!r) return send(ws, { type: 'error', msg: 'Room not found. Check the code?', fatal: true });
        }
        const who = hub.identify ? hub.identify(msg, null) : { uid: null, name: null, avatar: null };
        if (who.avatar) msg.avatar = who.avatar;
        const name = who.name || String(msg.name || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Diver';
        const pid = typeof msg.pid === 'string' && msg.pid.length <= 40 ? msg.pid : crypto.randomUUID();
        ws.room = r; ws.pid = pid;
        let p = r.players.find((x) => x.id === pid);
        if (p) {
          if (p.ws && p.ws !== ws) try { p.ws.close(); } catch {}
          p.ws = ws; p.connected = true; p.name = name; p.uid = (who.uid || pid);
          if (!r.hostId || !r.players.some((x) => x.id === r.hostId && !x.bot && x.connected)) r.hostId = p.id; // rejoining player takes over an empty host seat
        } else if (r.status === 'lobby' && r.players.length < Rules.MAX_PLAYERS) {
          const i = r.players.length;
          const usedColors = new Set(r.players.map((x) => x.color));
          const ci = COLORS.findIndex((c) => !usedColors.has(c));
          const wanted = typeof msg.avatar === 'string' && hub.avatars.includes(msg.avatar) && !r.players.some((x) => x.avatar === msg.avatar) ? msg.avatar : AVATARS[ci];
          p = { id: pid, uid: (who.uid || pid), name, color: COLORS[ci], avatar: wanted, score: 0, rack: [], connected: true, ws, streak: 0, lastGain: null, powers: [], riptide: false };
          r.players.push(p);
          if (!r.hostId) r.hostId = pid;
          addLog(r, { kind: 'info', text: `${name} dived in.` });
        } else {
          ws.pid = pid; r.spectators.add(ws);
          send(ws, { type: 'toast', msg: r.status === 'lobby' ? 'Room is full — you are watching.' : 'Game in progress — you are watching.' });
        }
        send(ws, { type: 'joined', code: r.code, pid });
        broadcast(r);
        break;
      }
      case 'start':
        if (!room || !player || room.hostId !== player.id) return;
        if (room.status === 'playing') return;
        if (room.players.filter((p) => p.connected).length < (room.mode === 'boss' ? 1 : Rules.MIN_PLAYERS)) return send(ws, { type: 'error', msg: 'Need at least 2 divers to start.' });
        room.players = room.players.filter((p) => p.connected);
        startGame(room);
        broadcast(room);
        break;
      case 'settings': {
        if (!room || !player || room.hostId !== player.id || room.status !== 'lobby') return;
        if (msg.mode === 'versus' || msg.mode === 'boss') room.mode = msg.mode;
        if (msg.boss && Rules.BOSSES[msg.boss]) {
          if (!bossUnlocked(room, msg.boss)) return send(ws, { type: 'error', msg: `Beat ${Rules.BOSSES[Rules.BOSSES[msg.boss].unlock].name} first to unlock ${Rules.BOSSES[msg.boss].name}.` });
          room.bossKind = msg.boss;
        }
        broadcast(room);
        break;
      }
      case 'play':
      case 'swap':
      case 'pass': {
        if (!room || !player || room.status !== 'playing') return;
        if (room.players[room.turn].id !== player.id) return send(ws, { type: 'error', msg: 'Wait for your turn.' });
        if (msg.type === 'play') handlePlay(room, player, msg, ws);
        else if (msg.type === 'swap') handleSwap(room, player, msg, ws);
        else handlePass(room, player);
        break;
      }
      case 'power': {
        if (!room || !player || room.status !== 'playing') return;
        if (room.players[room.turn].id !== player.id) return send(ws, { type: 'error', msg: 'Power-ups work on your turn.' });
        const i = (player.powers || []).indexOf(msg.power);
        if (i < 0) return send(ws, { type: 'error', msg: "You don't have that power-up." });
        if (msg.power === 'riptide' && player.riptide) return send(ws, { type: 'error', msg: 'Riptide is already active.' });
        if (msg.power === 'shield') return send(ws, { type: 'error', msg: room.mode === 'boss' ? 'Coral Shield works by itself — it blocks the next boss attack.' : 'Coral Shield works by itself — keep it and it blocks the next Shark Bite.' });
        if (room.mode === 'boss' && room.boss && (msg.power === 'shark' || msg.power === 'ink')) {
          if (msg.power === 'ink' && room.boss.blinded) return send(ws, { type: 'error', msg: 'The boss is already blinded.' });
          player.powers.splice(i, 1);
          if (msg.power === 'shark') {
            player.stats.bites++;
            addLog(room, { kind: 'power', pid: player.id, text: `🦈 ${player.name} sends a shark at ${room.boss.name} for ${Rules.BOSS_SHARK_DAMAGE}!` });
            checkBounties(room, player, null, 'shark');
            broadcastRaw(room, { type: 'power', pid: player.id, power: 'shark', boss: true });
            if (damageBoss(room, player, Rules.BOSS_SHARK_DAMAGE, 'shark')) return;
          } else {
            room.boss.blinded = true;
            addLog(room, { kind: 'power', pid: player.id, text: `🐙 ${player.name} blinds ${room.boss.name} with ink — it will miss its next attack!` });
            checkBounties(room, player, null, 'ink');
            broadcastRaw(room, { type: 'power', pid: player.id, power: 'ink', boss: true });
          }
          broadcast(room);
          break;
        }
        let target = null;
        if (msg.power === 'shark') {
          target = room.players.find((x) => x.id === msg.target && x.id !== player.id);
          if (!target) return send(ws, { type: 'error', msg: 'Pick a rival to bite.' });
          if (!target.rack.length) return send(ws, { type: 'error', msg: `${target.name} has no shells to steal.` });
        }
        if (msg.power === 'ink') {
          const r = msg.r | 0, c = msg.c | 0;
          if (!(r >= 0 && c >= 0 && r < Rules.SIZE && c < Rules.SIZE) || room.board[r][c]) return send(ws, { type: 'error', msg: 'Ink an empty square.' });
          if ((room.inks || []).some((k) => k.r === r && k.c === c)) return send(ws, { type: 'error', msg: 'That square is already inked.' });
        }
        player.powers.splice(i, 1);
        const info = Rules.POWERS[msg.power];
        if (msg.power === 'riptide') player.riptide = true;
        else if (msg.power === 'bubble') { room.turnEndsAt += Rules.BUBBLE_SECONDS * 1000; armTimer(room); }
        else if (msg.power === 'pearl') player.rack.push({ id: 'w' + room.wildSeq++, letter: '', value: 0, blank: true });
        let extra = {};
        if (msg.power === 'shark') {
          const si = target.powers.indexOf('shield');
          if (si >= 0) {
            target.powers.splice(si, 1);
            addLog(room, { kind: 'power', pid: player.id, text: `🦈 ${player.name} bit at ${target.name}… blocked by 🪸 Coral Shield!` });
            extra = { target: target.id, blocked: true };
          } else {
            const tile = target.rack.splice(Math.floor(Math.random() * target.rack.length), 1)[0];
            player.rack.push(tile);
            addLog(room, { kind: 'power', pid: player.id, text: `🦈 ${player.name} bit a shell off ${target.name}!` });
            send(player.ws, { type: 'toast', msg: `🦈 You stole ${tile.blank ? 'a wild shell' : 'the letter ' + tile.letter} from ${target.name}!` });
            send(target.ws, { type: 'bitten', by: player.id, letter: tile.blank ? '✦' : tile.letter });
            extra = { target: target.id };
            player.stats.bites++;
            checkBounties(room, player, null, 'shark');
          }
        } else if (msg.power === 'ink') {
          room.inks = room.inks || [];
          room.inks.push({ r: msg.r | 0, c: msg.c | 0, by: player.id });
          addLog(room, { kind: 'power', pid: player.id, text: `🐙 ${player.name} inked a square on the reef!` });
          extra = { r: msg.r | 0, c: msg.c | 0 };
          checkBounties(room, player, null, 'ink');
        } else {
          addLog(room, { kind: 'power', pid: player.id, text: `${player.name} used ${info.icon} ${info.name}!` });
        }
        broadcastRaw(room, { type: 'power', pid: player.id, power: msg.power, ...extra });
        broadcast(room);
        break;
      }
      case 'hint': {
        if (!room || !player || room.status !== 'playing' || player.surrendered) return;
        if (room.players[room.turn].id !== player.id) return send(ws, { type: 'error', msg: 'Hints work on your turn.' });
        handleHint(room, player, ws);
        break;
      }
      case 'surrender':
        if (!room || !player || room.status !== 'playing' || player.surrendered) return;
        handleSurrender(room, player);
        break;
      case 'restart': {
        if (!room || !player || room.hostId !== player.id || room.status === 'lobby') return;
        const ready = room.players.filter((p) => p.connected);
        if (ready.length < (room.mode === 'boss' ? 1 : Rules.MIN_PLAYERS)) return send(ws, { type: 'error', msg: 'Need at least 2 divers to restart.' });
        room.players = ready;
        startGame(room);
        addLog(room, { kind: 'info', text: `🔄 ${player.name} restarted the game.` });
        broadcast(room);
        break;
      }
      case 'preview': {
        if (!room || !player || room.status !== 'playing' || room.players[room.turn].id !== player.id) return;
        const cells = (Array.isArray(msg.cells) ? msg.cells : []).slice(0, 7).map((c) => ({ r: c.r | 0, c: c.c | 0 }));
        broadcastRaw(room, { type: 'preview', pid: player.id, cells }, ws);
        break;
      }
      case 'react': {
        if (!room || !player) return;
        const emoji = ['👏', '🔥', '😮', '😂', '🐟', '💀'].includes(msg.emoji) ? msg.emoji : null;
        if (emoji) broadcastRaw(room, { type: 'react', pid: player.id, emoji });
        break;
      }
      case 'rematch':
        if (!room || !player || room.hostId !== player.id || room.status !== 'ended') return;
        room.status = 'lobby';
        room.players = room.players.filter((p) => p.connected);
        room.board = Rules.emptyBoard(); room.lastMove = null; room.log = [];
        for (const p of room.players) { p.score = 0; p.rack = []; p.streak = 0; p.lastGain = null; p.powers = []; p.riptide = false; p.bounties = []; p.skin = null; }
        room.chests = []; room.inks = []; room.event = null; room.awards = []; room.boss = null; room.result = null;
        addLog(room, { kind: 'info', text: 'Back to the lobby for a rematch.' });
        broadcast(room);
        break;
    }
  });

  ws.on('close', () => {
    const room = ws.room;
    if (!room) return;
    room.spectators.delete(ws);
    const p = room.players.find((x) => x.ws === ws);
    if (!p) return;
    p.connected = false; p.ws = null;
    if (room.status === 'lobby') {
      room.players = room.players.filter((x) => x !== p);
      addLog(room, { kind: 'info', text: `${p.name} swam away.` });
    }
    if (room.hostId === p.id) room.hostId = (room.players.find((x) => x.connected) || {}).id || null;
    if (room.status === 'playing') {
      if (!room.players.some((x) => x.connected)) { clearTimeout(room.timer); }
      else if (room.players[room.turn] === p) {
        // grace period: a quick refresh shouldn't cost the turn
        const moveAt = room.moveNo, turnAt = room.turn, roundAt = room.round;
        setTimeout(() => {
          if (room.status !== 'playing' || p.connected || room.players[room.turn] !== p) return;
          if (room.moveNo !== moveAt || room.turn !== turnAt || room.round !== roundAt) return;
          addLog(room, { kind: 'pass', pid: p.id, text: `${p.name} lost connection — skipping.` });
          p.streak = 0;
          endTurn(room, false);
        }, 10000);
      }
    }
    broadcast(room);
  });
}

// clean up empty rooms
setInterval(() => {
  for (const [code, r] of rooms) {
    const anyone = r.players.some((p) => p.connected) || r.spectators.size;
    if (anyone) { r.emptySince = 0; continue; }
    if (!r.emptySince) r.emptySince = Date.now();
    // keep empty rooms for 3 minutes so refreshes and dropped connections can come back
    if (Date.now() - r.emptySince > 3 * 60 * 1000) { clearTimeout(r.timer); rooms.delete(code); hub.unregister(code); }
  }
}, 30 * 1000);

module.exports = {
  id: 'wordreef',
  init(h) { hub = h; },
  handleConnection,
};
