// Splash! — sea-themed shedding card game for Tidepool Arcade.
'use strict';
const { makeKit } = require('../../server/roomkit');
const R = require('./shared/rules');

const FAST = !!process.env.SPLASH_FAST;
const CATCH_MS = FAST ? 60 : 4000;

const kit = makeKit({
  gameId: 'splash', maxPlayers: R.MAX_SEATS, bots: true,
  newRoom: () => ({ round: 0, maxRounds: 3, draw: [], discard: [], color: 0, dir: 1, turn: 0, pending: null, drawn: null, splashWatch: null, results: null, winnerIds: [], moveNo: 0, lastMove: null, turnEndsAt: 0 }),
  newPlayer: () => ({ hand: [], called: false }),
  info: (room) => ({ mode: `${room.maxRounds} round${room.maxRounds > 1 ? 's' : ''}` }),
  publicState(room, forPid) {
    const me = room.players.find((p) => p.id === forPid);
    const cur = room.players[room.turn];
    return {
      type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
      players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, bot: !!p.bot, connected: p.bot || p.connected, score: p.score, cards: p.hand.length, called: p.called })),
      hand: me ? me.hand : [], top: room.discard[room.discard.length - 1] || null, under: room.discard.slice(-4, -1), drawCount: room.draw.length,
      color: room.color, dir: room.dir, pending: room.pending, turnPid: room.status === 'playing' && cur ? cur.id : null,
      drawn: me && room.drawn && room.drawn.pid === me.id ? room.drawn.card : null,
      splashWatch: room.splashWatch ? { pid: room.splashWatch.pid, until: room.splashWatch.until } : null,
      round: room.round, maxRounds: room.maxRounds, turnEndsAt: room.turnEndsAt, turnSeconds: R.TURN_SECONDS,
      results: room.results, winnerIds: room.winnerIds, lastMove: room.lastMove, moveNo: room.moveNo, log: room.log.slice(-30),
    };
  },
  onMessage(room, player, msg, ws) {
    if (!player) return;
    const err = (m) => kit.send(ws, { type: 'error', msg: m });
    switch (msg.type) {
      case 'settings':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        if (R.ROUND_OPTIONS.includes(msg.rounds)) room.maxRounds = msg.rounds;
        kit.broadcast(room);
        break;
      case 'start':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        room.players = room.players.filter((p) => p.bot || p.connected);
        if (room.players.length < 2) return err('Need at least 2 players — add a bot?');
        for (const p of room.players) p.score = 0;
        room.round = 0; room.winnerIds = []; room.log = [];
        dealRound(room);
        break;
      case 'play': {
        if (room.status !== 'playing' || room.players[room.turn] !== player) return err('Wait for your turn.');
        const e = doPlay(room, player, msg.id | 0, msg.color, msg.target, !!msg.splash);
        if (e) err(e);
        break;
      }
      case 'draw':
        if (room.status !== 'playing' || room.players[room.turn] !== player) return err('Wait for your turn.');
        doDraw(room, player);
        break;
      case 'keep':
        if (room.status !== 'playing' || room.players[room.turn] !== player || !room.drawn) return;
        room.drawn = null; addMove(room, player, 'keep'); advance(room, 1); kit.broadcast(room);
        break;
      case 'splash':
        if (room.status !== 'playing') return;
        if (room.splashWatch && room.splashWatch.pid === player.id) { safeSplash(room, player); }
        else if (player.hand.length <= 2 && room.players[room.turn] === player) { player.called = true; kit.broadcastRaw(room, { type: 'splashCall', pid: player.id }); kit.broadcast(room); }
        break;
      case 'catch': {
        const w = room.splashWatch;
        if (room.status !== 'playing' || !w || w.pid === player.id) return;
        const victim = room.players.find((p) => p.id === w.pid);
        room.splashWatch = null; clearTimeout(room.timers.splash);
        give(room, victim, 2);
        kit.addLog(room, { kind: 'catch', pid: player.id, text: `🎣 ${player.name} caught ${victim.name} not calling SPLASH! +2 cards` });
        kit.broadcastRaw(room, { type: 'caught', by: player.id, pid: victim.id });
        kit.broadcast(room);
        break;
      }
      case 'next':
        if (room.hostId !== player.id) return;
        if (room.status === 'roundEnd') dealRound(room);
        else if (room.status === 'ended') { room.status = 'lobby'; room.results = null; room.round = 0; for (const p of room.players) { p.hand = []; p.score = 0; } room.players = room.players.filter((p) => p.bot || p.connected); kit.broadcast(room); }
        break;
    }
  },
  onLeave(room, p) {
    if (room.status === 'playing' && room.players[room.turn] === p) { clearTimeout(room.timers.turn); room.timers.turn = setTimeout(() => { if (!p.connected) botMove(room, p); }, 6000); }
  },
});

function addMove(room, p, kind, extra = {}) { room.moveNo++; room.lastMove = { moveNo: room.moveNo, pid: p.id, kind, ...extra }; }

function refill(room) {
  if (room.draw.length) return;
  const top = room.discard.pop();
  room.draw = R.shuffle(room.discard);
  room.discard = [top];
  kit.addLog(room, { kind: 'info', text: '🌊 The discard pile is shuffled back into the sea.' });
}
function give(room, p, n) {
  for (let i = 0; i < n; i++) { refill(room); if (room.draw.length) p.hand.push(room.draw.pop()); }
  p.called = false;
}

function dealRound(room) {
  kit.clearTimers(room);
  room.round++;
  room.draw = R.shuffle(R.deck());
  room.discard = []; room.pending = null; room.drawn = null; room.splashWatch = null; room.results = null; room.dir = 1;
  for (const p of room.players) { p.hand = []; p.called = false; give(room, p, R.HAND); }
  let first;
  do { first = room.draw.pop(); if (R.isWild(first)) room.draw.unshift(first); } while (R.isWild(first));
  room.discard.push(first); room.color = first.color;
  room.turn = (room.round - 1) % room.players.length;
  room.status = 'playing'; room.lastMove = null;
  kit.addLog(room, { kind: 'round', text: `Round ${room.round} — first card: ${R.label(first)}` });
  kit.broadcastRaw(room, { type: 'deal', round: room.round });
  beginTurn(room);
  kit.broadcast(room);
}

function beginTurn(room) {
  clearTimeout(room.timers.turn);
  const p = room.players[room.turn];
  room.turnEndsAt = Date.now() + R.TURN_SECONDS * 1000;
  if (p.bot || !p.connected) room.timers.turn = setTimeout(() => botMove(room, p), FAST ? 15 : p.bot ? 900 + Math.random() * 900 : 1500);
  else room.timers.turn = setTimeout(() => { if (room.players[room.turn] === p && room.status === 'playing') { kit.addLog(room, { kind: 'info', pid: p.id, text: `⏰ ${p.name} ran out of time.` }); botMove(room, p); } }, R.TURN_SECONDS * 1000 + 300);
}

function advance(room, steps) {
  const n = room.players.length;
  room.turn = ((room.turn + room.dir * steps) % n + n) % n;
  room.drawn = null;
  beginTurn(room);
}

function doPlay(room, p, id, color, target, splash) {
  const idx = p.hand.findIndex((c) => c.id === id);
  if (idx < 0) return "That card isn't in your hand.";
  const card = p.hand[idx];
  if (room.drawn && room.drawn.card.id !== id) return 'You can only play the card you just drew (or keep it).';
  const top = room.discard[room.discard.length - 1];
  if (!R.canPlay(card, top, room.color, room.pending)) return room.pending ? `Stack a ${R.KINDS[room.pending.kind].name} or draw ${room.pending.amount}.` : "That card doesn't match the colour or symbol.";
  if (R.isWild(card) && !(color >= 0 && color < 4)) return 'Pick a colour.';
  let swapWith = null;
  if (card.kind === 'swap') { swapWith = room.players.find((x) => x.id === target && x !== p); if (!swapWith) return 'Pick someone to swap hands with.'; }
  if (splash && p.hand.length === 2) p.called = true;

  p.hand.splice(idx, 1);
  room.discard.push(card);
  room.color = R.isWild(card) ? color : card.color;
  room.drawn = null;
  let skip = 1;
  const n = room.players.length;
  if (card.kind === 'sting') skip = 2;
  if (card.kind === 'current') { room.dir *= -1; if (n === 2) skip = 2; }
  if (card.kind === 'net' || card.kind === 'kraken') {
    const add = card.kind === 'net' ? 2 : 3;
    room.pending = { kind: card.kind, amount: (room.pending ? room.pending.amount : 0) + add };
  }
  if (swapWith && p.hand.length) { const t = p.hand; p.hand = swapWith.hand; swapWith.hand = t; p.called = false; swapWith.called = false; }
  addMove(room, p, 'play', { card, color: room.color, swapWith: swapWith && swapWith.id, pending: room.pending });
  kit.addLog(room, { kind: card.kind === 'num' ? 'play' : 'action', pid: p.id, text: `${p.name}: ${R.label(card)}${R.isWild(card) ? ' → ' + R.COLORS[room.color].name : ''}${swapWith ? ` (swapped hands with ${swapWith.name}!)` : ''}${room.pending ? ` — ${room.pending.amount} pending!` : ''}` });

  if (p.hand.length === 0) return endRound(room, p), null;
  // forgot to call SPLASH? open the catch window
  for (const x of [p, swapWith].filter(Boolean)) {
    if (x.hand.length === 1 && !x.called) openSplashWatch(room, x);
  }
  advance(room, skip);
  kit.broadcast(room);
  return null;
}

function doDraw(room, p) {
  if (room.drawn) return;
  if (room.pending) {
    const amt = room.pending.amount;
    give(room, p, amt);
    kit.addLog(room, { kind: 'draw', pid: p.id, text: `${p.name} draws ${amt}! 😵` });
    addMove(room, p, 'drawMany', { n: amt });
    room.pending = null;
    advance(room, 1);
    kit.broadcast(room);
    return;
  }
  give(room, p, 1);
  const card = p.hand[p.hand.length - 1];
  addMove(room, p, 'draw', { n: 1 });
  const top = room.discard[room.discard.length - 1];
  if (card && R.canPlay(card, top, room.color, null)) {
    room.drawn = { pid: p.id, card };
    kit.broadcast(room);
    if (p.bot || !p.connected) room.timers.turn = setTimeout(() => botMove(room, p), FAST ? 10 : 700);
  } else {
    kit.addLog(room, { kind: 'draw', pid: p.id, text: `${p.name} draws a card.` });
    advance(room, 1);
    kit.broadcast(room);
  }
}

function openSplashWatch(room, p) {
  room.splashWatch = { pid: p.id, until: Date.now() + CATCH_MS };
  kit.broadcastRaw(room, { type: 'splashWatch', pid: p.id, until: room.splashWatch.until });
  clearTimeout(room.timers.splash);
  room.timers.splash = setTimeout(() => { if (room.splashWatch && room.splashWatch.pid === p.id) { room.splashWatch = null; kit.broadcast(room); } }, CATCH_MS);
  // bots react: the owner may remember, others may pounce
  if (p.bot) room.timers.splashOwn = setTimeout(() => { if (room.splashWatch && room.splashWatch.pid === p.id && Math.random() < 0.75) safeSplash(room, p); }, FAST ? 5 : 300 + Math.random() * 900);
  for (const b of room.players.filter((x) => x.bot && x !== p)) {
    room.timers['catch' + b.id] = setTimeout(() => {
      const w = room.splashWatch;
      if (w && w.pid === p.id && Math.random() < 0.5) {
        room.splashWatch = null; clearTimeout(room.timers.splash); give(room, p, 2);
        kit.addLog(room, { kind: 'catch', pid: b.id, text: `🎣 ${b.name} caught ${p.name} not calling SPLASH! +2 cards` });
        kit.broadcastRaw(room, { type: 'caught', by: b.id, pid: p.id }); kit.broadcast(room);
      }
    }, FAST ? 30 : 1500 + Math.random() * 2000);
  }
}
function safeSplash(room, p) {
  room.splashWatch = null; clearTimeout(room.timers.splash);
  p.called = true;
  kit.addLog(room, { kind: 'splash', pid: p.id, text: `💦 ${p.name} shouts SPLASH! One card left.` });
  kit.broadcastRaw(room, { type: 'splashCall', pid: p.id });
  kit.broadcast(room);
}

function endRound(room, winner) {
  kit.clearTimers(room);
  let pot = 0;
  const rows = room.players.map((p) => { const pts = p.hand.reduce((a, c) => a + R.points(c), 0); if (p !== winner) pot += pts; return { id: p.id, left: p.hand.length, pts: p === winner ? 0 : pts, hand: p.hand.slice() }; });
  winner.score += pot;
  rows.find((r) => r.id === winner.id).gain = pot;
  room.results = { round: room.round, winner: winner.id, rows };
  kit.addLog(room, { kind: 'win', pid: winner.id, text: `🏆 ${winner.name} empties their hand and scores +${pot}!` });
  kit.broadcastRaw(room, { type: 'roundWin', pid: winner.id });
  if (room.round >= room.maxRounds) {
    room.status = 'ended';
    const best = Math.max(...room.players.map((p) => p.score));
    room.winnerIds = room.players.filter((p) => p.score === best).map((p) => p.id);
    kit.report(room, kit.placesByScore(room.players), `${room.maxRounds} round${room.maxRounds === 1 ? "" : "s"}`);
    kit.addLog(room, { kind: 'win', text: `👑 ${room.players.filter((p) => room.winnerIds.includes(p.id)).map((p) => p.name).join(' & ')} wins Splash! with ${best}` });
  } else {
    room.status = 'roundEnd';
    room.timers.next = setTimeout(() => { if (room.status === 'roundEnd') dealRound(room); }, FAST ? 50 : 20000);
  }
  kit.broadcast(room);
}

// ---------- bots ----------
function bestColor(hand) {
  const cnt = [0, 0, 0, 0];
  for (const c of hand) if (c.color != null) cnt[c.color]++;
  return cnt.indexOf(Math.max(...cnt));
}
function botMove(room, p) {
  if (room.status !== 'playing' || room.players[room.turn] !== p) return;
  const top = room.discard[room.discard.length - 1];
  let options = p.hand.filter((c) => R.canPlay(c, top, room.color, room.pending));
  if (room.drawn) options = options.filter((c) => c.id === room.drawn.card.id);
  if (!options.length) { if (room.drawn) { room.drawn = null; addMove(room, p, 'keep'); advance(room, 1); kit.broadcast(room); } else doDraw(room, p); return; }
  const n = room.players.length;
  const next = room.players[((room.turn + room.dir) % n + n) % n];
  const threat = next.hand.length <= 2;
  const score = (c) => {
    let s = 0;
    if (R.isWild(c)) s -= 30;               // save wilds
    if (c.kind !== 'num') s += threat ? 25 : 5;
    if (c.kind === 'num') s += c.value;     // dump high numbers
    if (c.color === room.color) s += 3;
    if (c.kind === 'swap') s += p.hand.length > 4 && room.players.some((x) => x !== p && x.hand.length < p.hand.length - 2) ? 60 : -50;
    return s;
  };
  options.sort((a, b) => score(b) - score(a));
  const card = options[0];
  let target;
  if (card.kind === 'swap') target = room.players.filter((x) => x !== p).sort((a, b) => a.hand.length - b.hand.length)[0].id;
  const splash = p.hand.length === 2 && Math.random() < 0.8;
  doPlay(room, p, card.id, R.isWild(card) ? bestColor(p.hand.filter((c) => c.id !== card.id)) : undefined, target, splash);
}

module.exports = kit.module;
