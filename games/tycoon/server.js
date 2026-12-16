// Reef Tycoon — Tidepool Arcade. Buy reef property, charge rent, build resorts, bankrupt your rivals.
'use strict';
const { makeKit } = require('../../server/roomkit');
const R = require('./shared/rules');

const FAST = !!process.env.TYCOON_FAST;
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const N = R.SPACES.length;

const kit = makeKit({
  gameId: 'tycoon', maxPlayers: R.MAX_SEATS, bots: true,
  newRoom: () => ({ props: {}, turn: 0, phase: 'roll', again: false, dbl: 0, pot: 0, round: 1, maxRounds: 20, deck: [], card: null, moveNo: 0, lastMove: null, winnerIds: [], busyUntil: 0, turnEndsAt: 0, outOrder: [] }),
  newPlayer: () => ({ pos: 0, cash: R.START_CASH, out: false, skip: 0 }),
  info: (room) => ({ mode: `${room.maxRounds} rounds` }),
  publicState(room, forPid) {
    const me = room.players.find((p) => p.id === forPid);
    const cur = room.players[room.turn];
    return {
      type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
      players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, bot: !!p.bot, connected: p.bot || p.connected, pos: p.pos, cash: p.cash, out: p.out, skip: p.skip, worth: R.netWorth(p, room.props) })),
      props: room.props, turnPid: room.status === 'playing' && cur ? cur.id : null, phase: room.phase, again: room.again, pot: room.pot,
      round: room.round, maxRounds: room.maxRounds, card: room.card, turnEndsAt: room.turnEndsAt, busyUntil: room.busyUntil, turnSeconds: R.TURN_SECONDS,
      lastMove: room.lastMove, moveNo: room.moveNo, winnerIds: room.winnerIds, log: room.log.slice(-40),
    };
  },
  onMessage(room, player, msg, ws) {
    if (!player) return;
    const err = (m) => kit.send(ws, { type: 'error', msg: m });
    const mine = room.status === 'playing' && room.players[room.turn] === player;
    switch (msg.type) {
      case 'settings':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        if (R.ROUND_OPTIONS.includes(msg.rounds)) room.maxRounds = msg.rounds;
        kit.broadcast(room);
        break;
      case 'start':
        if (room.hostId !== player.id || room.status === 'playing') return;
        room.players = room.players.filter((p) => p.bot || p.connected);
        if (room.players.length < 2) return err('Need at least 2 players — add a bot?');
        startGame(room);
        break;
      case 'roll':
        if (!mine) return err('Wait for your turn.');
        if (room.phase !== 'roll' || Date.now() < room.busyUntil) return;
        doRoll(room, player);
        break;
      case 'buy':
        if (!mine || room.phase !== 'buy') return;
        doBuy(room, player);
        break;
      case 'skip':
        if (!mine || room.phase !== 'buy') return;
        kit.addLog(room, { kind: 'info', pid: player.id, text: `${player.name} passed on ${R.SPACES[player.pos].name}.` });
        room.phase = 'done'; armTimer(room); kit.broadcast(room);
        break;
      case 'upgrade': {
        if (!mine || room.phase === 'buy') return err('Upgrade on your turn.');
        const e = doUpgrade(room, player, msg.i | 0);
        if (e) return err(e);
        kit.broadcast(room);
        break;
      }
      case 'end':
        if (!mine || room.phase !== 'done' || Date.now() < room.busyUntil - 200) return;
        endTurn(room);
        break;
      case 'again':
        if (room.hostId !== player.id || room.status !== 'ended') return;
        room.status = 'lobby'; room.props = {}; room.lastMove = null; room.winnerIds = []; room.card = null;
        room.players = room.players.filter((p) => p.bot || p.connected);
        for (const p of room.players) Object.assign(p, { pos: 0, cash: R.START_CASH, out: false, skip: 0 });
        kit.broadcast(room);
        break;
    }
  },
  onLeave(room, p) { if (room.status === 'playing' && room.players[room.turn] === p) armTimer(room); },
});

// ---------- flow ----------
function startGame(room) {
  kit.clearTimers(room);
  for (const p of room.players) Object.assign(p, { pos: 0, cash: R.START_CASH, out: false, skip: 0 });
  shuffle(room.players);
  Object.assign(room, { status: 'playing', props: {}, turn: 0, phase: 'roll', again: false, dbl: 0, pot: 0, round: 1, deck: shuffle(R.CARDS.map((_, i) => i)), card: null, lastMove: null, winnerIds: [], busyUntil: 0, outOrder: [] });
  room.log = [];
  kit.addLog(room, { kind: 'info', text: `🏝️ Welcome to Reef Tycoon! Everyone starts with $${R.START_CASH}. ${room.maxRounds} rounds — richest wins.` });
  beginTurn(room);
  kit.broadcast(room);
}

const alive = (room) => room.players.filter((p) => !p.out);

function beginTurn(room) {
  room.phase = 'roll'; room.card = null;
  armTimer(room);
}

function armTimer(room) {
  clearTimeout(room.timers.turn);
  const p = room.players[room.turn];
  if (!p || room.status !== 'playing') return;
  const wait = Math.max(0, room.busyUntil - Date.now());
  const human = !p.bot && p.connected;
  room.turnEndsAt = Date.now() + wait + (human ? R.TURN_SECONDS * 1000 : 0);
  const delay = FAST ? 20 : wait + (p.bot ? 650 + Math.random() * 500 : human ? R.TURN_SECONDS * 1000 : 2500);
  const at = room.moveNo, phase = room.phase, turn = room.turn;
  room.timers.turn = setTimeout(() => {
    if (room.status !== 'playing' || room.turn !== turn || room.phase !== phase || room.moveNo !== at) return;
    autoAct(room, p);
  }, delay);
}

function autoAct(room, p) {
  if (room.phase === 'roll') return doRoll(room, p);
  if (room.phase === 'buy') {
    const s = R.SPACES[p.pos];
    const wouldSet = R.groupMembers(s.group).every((j) => j === p.pos || (room.props[j] && room.props[j].owner === p.id));
    if (p.bot && (p.cash - s.price >= 150 || (wouldSet && p.cash >= s.price))) return doBuy(room, p);
    room.phase = 'done'; kit.addLog(room, { kind: 'info', pid: p.id, text: `${p.name} passed on ${s.name}.` });
    armTimer(room); kit.broadcast(room); return;
  }
  if (room.phase === 'done') {
    if (p.bot) { // build when comfortably rich
      for (let guard = 0; guard < 6; guard++) {
        const opts = Object.keys(room.props).map(Number).filter((i) => room.props[i].owner === p.id && R.ownsSet(R.SPACES[i].group, p.id, room.props) && room.props[i].level < 3 && p.cash - R.SPACES[i].upgrade >= 300);
        if (!opts.length) break;
        opts.sort((a, b) => room.props[a].level - room.props[b].level || R.SPACES[b].price - R.SPACES[a].price);
        doUpgrade(room, p, opts[0]);
      }
    }
    return endTurn(room);
  }
}

function moveSteps(room, p, steps, path) {
  const dir = steps < 0 ? -1 : 1;
  for (let k = 0; k < Math.abs(steps); k++) {
    p.pos = (p.pos + dir + N) % N;
    path.push(p.pos);
    if (p.pos === 0 && dir > 0) { p.cash += R.PAYDAY; kit.addLog(room, { kind: 'cash', pid: p.id, text: `💰 ${p.name} sails past Payday Dock: +$${R.PAYDAY}` }); }
  }
}

function doRoll(room, p) {
  const d = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
  const doubles = d[0] === d[1];
  room.moveNo++;
  room.card = null;
  const mv = { moveNo: room.moveNo, pid: p.id, dice: d, from: p.pos, path: [], tp: null };
  room.lastMove = mv;
  if (p.skip > 0) { // stuck at the wreck: doubles frees you
    if (doubles) { p.skip = 0; kit.addLog(room, { kind: 'info', pid: p.id, text: `🎲 Doubles! ${p.name} breaks free of the Shipwreck.` }); }
    else {
      p.skip--; kit.addLog(room, { kind: 'info', pid: p.id, text: `⚓ ${p.name} rolled ${d[0]}+${d[1]} — still stuck at the Shipwreck.` });
      room.again = false; room.phase = 'done'; room.busyUntil = Date.now() + 700; armTimer(room); kit.broadcast(room); return;
    }
  } else kit.addLog(room, { kind: 'roll', pid: p.id, text: `🎲 ${p.name} rolled ${d[0]} + ${d[1]}${doubles ? ' — doubles!' : ''}` });
  moveSteps(room, p, d[0] + d[1], mv.path);
  room.again = doubles && room.dbl < 1 && !p.skip;
  room.phase = 'done';
  land(room, p, mv, 0);
  if (p.skip || p.out) room.again = false;
  room.busyUntil = Date.now() + mv.path.length * R.STEP_MS + (mv.tp != null ? 700 : 0) + 450;
  if (checkEnd(room)) return;
  armTimer(room);
  kit.broadcast(room);
}

function land(room, p, mv, depth) {
  const s = R.SPACES[p.pos];
  if (s.kind === 'prop') {
    const st = room.props[p.pos];
    if (!st) {
      if (p.cash >= s.price) room.phase = 'buy';
      else kit.addLog(room, { kind: 'info', pid: p.id, text: `${p.name} can't afford ${s.name} ($${s.price}).` });
    } else if (st.owner !== p.id) {
      const owner = room.players.find((x) => x.id === st.owner);
      const rent = R.rentFor(p.pos, room.props);
      if (owner && !owner.out) { const paid = charge(room, p, rent, owner); kit.addLog(room, { kind: 'rent', pid: p.id, text: `🏠 ${p.name} paid $${paid} rent to ${owner.name} for ${s.name}.` }); }
    }
  } else if (s.kind === 'toll') {
    const paid = charge(room, p, R.SHARK_TOLL, null); room.pot += paid;
    kit.addLog(room, { kind: 'rent', pid: p.id, text: `🦈 Shark Toll! ${p.name} pays $${paid} into the Lazy Lagoon pot.` });
  } else if (s.kind === 'lagoon') {
    if (room.pot) { p.cash += room.pot; kit.addLog(room, { kind: 'cash', pid: p.id, text: `🛟 ${p.name} floats into the Lazy Lagoon and scoops the $${room.pot} pot!` }); room.pot = 0; }
    else kit.addLog(room, { kind: 'info', pid: p.id, text: `🛟 ${p.name} relaxes in the Lazy Lagoon.` });
  } else if (s.kind === 'whirl') {
    whirl(room, p, mv);
  } else if (s.kind === 'card' && depth < 2) {
    if (!room.deck.length) room.deck = shuffle(R.CARDS.map((_, i) => i));
    const c = R.CARDS[room.deck.pop()];
    room.card = { pid: p.id, text: c.text };
    kit.addLog(room, { kind: 'card', pid: p.id, text: `🌊 ${p.name}: ${c.text}` });
    if (c.cash > 0) p.cash += c.cash;
    else if (c.cash < 0) room.pot += charge(room, p, -c.cash, null);
    else if (c.moveTo != null) { moveSteps(room, p, (c.moveTo - p.pos + N) % N || N, mv.path); land(room, p, mv, depth + 1); }
    else if (c.move) { moveSteps(room, p, c.move, mv.path); land(room, p, mv, depth + 1); }
    else if (c.whirl) whirl(room, p, mv);
    else if (c.each > 0) { for (const o of alive(room)) if (o !== p) p.cash += charge(room, o, c.each, null); }
    else if (c.each < 0) { for (const o of alive(room)) if (o !== p && !p.out) charge(room, p, -c.each, o); }
    else if (c.perLevel) { const lv = Object.values(room.props).filter((st) => st.owner === p.id).reduce((a, st) => a + st.level, 0); if (lv) room.pot += charge(room, p, lv * c.perLevel, null); }
    else if (c.freeUpgrade) {
      const opts = Object.keys(room.props).map(Number).filter((i) => room.props[i].owner === p.id && room.props[i].level < 3 && R.ownsSet(R.SPACES[i].group, p.id, room.props)).sort((a, b) => R.SPACES[a].price - R.SPACES[b].price);
      if (opts.length) { room.props[opts[0]].level++; kit.addLog(room, { kind: 'cash', pid: p.id, text: `🦀 ${R.SPACES[opts[0]].name} becomes a ${R.LEVELS[room.props[opts[0]].level]}!` }); }
      else kit.addLog(room, { kind: 'info', pid: p.id, text: '…but you have no full set to upgrade yet.' });
    }
  }
}

function whirl(room, p, mv) {
  p.pos = R.WRECK; p.skip = 1; mv.tp = R.WRECK; room.again = false;
  kit.addLog(room, { kind: 'rent', pid: p.id, text: `🌀 ${p.name} is sucked into the Whirlpool and washes up at the Shipwreck! (roll doubles to escape, or wait a turn)` });
}

// take money from p (raising cash if needed); returns what was actually paid
function charge(room, p, amt, creditor) {
  p.cash -= amt;
  if (p.cash < 0) liquidate(room, p);
  let paid = amt;
  if (p.cash < 0) { paid = amt + p.cash; bankrupt(room, p, creditor); }
  if (creditor) creditor.cash += paid;
  return paid;
}
function liquidate(room, p) {
  const mine = () => Object.keys(room.props).map(Number).filter((i) => room.props[i].owner === p.id);
  while (p.cash < 0) { // sell upgrades first, priciest first
    const up = mine().filter((i) => room.props[i].level > 0).sort((a, b) => R.SPACES[b].upgrade - R.SPACES[a].upgrade)[0];
    if (up == null) break;
    room.props[up].level--; p.cash += Math.floor(R.SPACES[up].upgrade / 2);
    kit.addLog(room, { kind: 'info', pid: p.id, text: `🔨 ${p.name} sells an upgrade on ${R.SPACES[up].name}.` });
  }
  while (p.cash < 0) { // then sell property back to the bank, cheapest first
    const pr = mine().sort((a, b) => R.SPACES[a].price - R.SPACES[b].price)[0];
    if (pr == null) break;
    delete room.props[pr]; p.cash += Math.floor(R.SPACES[pr].price / 2);
    kit.addLog(room, { kind: 'info', pid: p.id, text: `🏷️ ${p.name} sells ${R.SPACES[pr].name} to the bank.` });
  }
}
function bankrupt(room, p, creditor) {
  p.cash = 0; p.out = true; p.skip = 0;
  for (const i of Object.keys(room.props)) if (room.props[i].owner === p.id) delete room.props[i];
  room.outOrder.push(p.id);
  kit.addLog(room, { kind: 'win', pid: p.id, text: `💸 ${p.name} is bankrupt${creditor ? ` — ${creditor.name} takes the last of their shells` : ''}!` });
}

function doBuy(room, p) {
  const s = R.SPACES[p.pos];
  if (room.props[p.pos] || p.cash < s.price) return;
  p.cash -= s.price; room.props[p.pos] = { owner: p.id, level: 0 };
  room.moveNo++;
  const set = R.ownsSet(s.group, p.id, room.props);
  kit.addLog(room, { kind: 'buy', pid: p.id, text: `🏷️ ${p.name} bought ${s.name} for $${s.price}${set ? ` — full ${R.GROUPS[s.group].name} set! Rent doubles.` : '.'}` });
  room.phase = 'done'; armTimer(room); kit.broadcast(room);
}

function doUpgrade(room, p, i) {
  const s = R.SPACES[i], st = room.props[i];
  if (!s || s.kind !== 'prop' || !st || st.owner !== p.id) return "That isn't yours.";
  if (!R.ownsSet(s.group, p.id, room.props)) return `Own the whole ${R.GROUPS[s.group].name} set first.`;
  if (st.level >= 3) return 'Already a Resort!';
  if (p.cash < s.upgrade) return `Upgrading costs $${s.upgrade}.`;
  p.cash -= s.upgrade; st.level++;
  kit.addLog(room, { kind: 'buy', pid: p.id, text: `🔨 ${p.name} built a ${R.LEVELS[st.level]} on ${s.name}.` });
  return null;
}

function endTurn(room) {
  const p = room.players[room.turn];
  if (room.again && !p.out) { room.again = false; room.dbl++; kit.addLog(room, { kind: 'info', pid: p.id, text: `🎲 ${p.name} rolls again for doubles.` }); beginTurn(room); kit.broadcast(room); return; }
  room.dbl = 0; room.again = false;
  let guard = 0, wrapped = false;
  do { room.turn = (room.turn + 1) % room.players.length; if (room.turn === 0) wrapped = true; } while (room.players[room.turn].out && guard++ < room.players.length);
  if (wrapped) {
    room.round++;
    if (room.round > room.maxRounds) return finish(room, 'rounds');
    kit.addLog(room, { kind: 'info', text: `— Round ${room.round} of ${room.maxRounds} —` });
  }
  beginTurn(room);
  kit.broadcast(room);
}

function checkEnd(room) {
  if (alive(room).length <= 1) { finish(room, 'bankrupt'); return true; }
  return false;
}

function finish(room, why) {
  kit.clearTimers(room);
  room.status = 'ended';
  const standing = alive(room).sort((a, b) => R.netWorth(b, room.props) - R.netWorth(a, room.props));
  const top = standing.length ? R.netWorth(standing[0], room.props) : 0;
  room.winnerIds = standing.filter((p) => R.netWorth(p, room.props) === top).map((p) => p.id);
  const names = room.players.filter((p) => room.winnerIds.includes(p.id)).map((p) => p.name).join(' & ');
  kit.addLog(room, { kind: 'win', text: why === 'rounds' ? `🏁 ${room.maxRounds} rounds are up! ${names} is the richest tycoon with $${top}.` : `🏆 ${names} is the last tycoon standing!` });
  const entries = [];
  let place = 0, last = null;
  standing.forEach((p, i) => { const w = R.netWorth(p, room.props); if (w !== last) { place = i + 1; last = w; } entries.push({ p, place, won: room.winnerIds.includes(p.id), score: w }); });
  const outs = room.outOrder.map((id) => room.players.find((p) => p.id === id)).filter(Boolean).reverse();
  outs.forEach((p, i) => entries.push({ p, place: standing.length + i + 1, won: false, score: 0 }));
  kit.report(room, entries, `${room.maxRounds} rounds`);
  kit.broadcast(room);
}

module.exports = kit.module;
