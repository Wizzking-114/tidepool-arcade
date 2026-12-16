// Snakes & Ladders — Tidepool Arcade. Roll, climb ladders, dodge sea snakes, first to 100 wins.
'use strict';
const { makeKit } = require('../../server/roomkit');
const R = require('./shared/rules');

const kit = makeKit({
  gameId: 'snakes', maxPlayers: R.MAX_SEATS, bots: true,
  newRoom: () => ({ board: R.genBoard(), turn: 0, bonus: 0, moveNo: 0, lastMove: null, winnerIds: [], turnEndsAt: 0, busyUntil: 0 }),
  newPlayer: () => ({ pos: 0, climbs: 0, bites: 0 }),
  info: () => ({ mode: 'First to 100' }),
  publicState(room, forPid) {
    const me = room.players.find((p) => p.id === forPid);
    const cur = room.players[room.turn];
    return {
      type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
      players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, bot: !!p.bot, connected: p.bot || p.connected, pos: p.pos, climbs: p.climbs, bites: p.bites })),
      board: room.board, turnPid: room.status === 'playing' && cur ? cur.id : null, bonus: room.bonus,
      turnEndsAt: room.turnEndsAt, busyUntil: room.busyUntil, turnSeconds: R.TURN_SECONDS,
      lastMove: room.lastMove, moveNo: room.moveNo, winnerIds: room.winnerIds, log: room.log.slice(-30),
    };
  },
  onMessage(room, player, msg, ws) {
    if (!player) return;
    const err = (m) => kit.send(ws, { type: 'error', msg: m });
    switch (msg.type) {
      case 'start':
        if (room.hostId !== player.id || room.status === 'playing') return;
        room.players = room.players.filter((p) => p.bot || p.connected);
        if (room.players.length < 2) return err('Need at least 2 players — add a bot?');
        startGame(room);
        break;
      case 'newBoard':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        room.board = R.genBoard(); kit.broadcast(room);
        break;
      case 'roll':
        if (room.status !== 'playing' || room.players[room.turn] !== player) return err('Wait for your turn.');
        if (Date.now() < room.busyUntil) return;
        doRoll(room, player);
        break;
      case 'again':
        if (room.hostId !== player.id || room.status !== 'ended') return;
        room.status = 'lobby'; room.board = R.genBoard(); room.lastMove = null; room.winnerIds = [];
        room.players = room.players.filter((p) => p.bot || p.connected);
        for (const p of room.players) { p.pos = 0; p.climbs = 0; p.bites = 0; }
        kit.broadcast(room);
        break;
    }
  },
  onLeave(room, p) {
    if (room.status === 'playing' && room.players[room.turn] === p) scheduleAuto(room, 5000);
  },
});

function startGame(room) {
  kit.clearTimers(room);
  for (const p of room.players) { p.pos = 0; p.climbs = 0; p.bites = 0; }
  room.status = 'playing'; room.turn = Math.floor(Math.random() * room.players.length); room.bonus = 0;
  room.lastMove = null; room.winnerIds = []; room.log = []; room.busyUntil = 0;
  kit.addLog(room, { kind: 'info', text: `🎲 ${room.players[room.turn].name} goes first. First to ${R.GOAL} wins!` });
  beginTurn(room);
  kit.broadcast(room);
}

function scheduleAuto(room, ms) {
  clearTimeout(room.timers.turn);
  const turnAt = room.turn, moveAt = room.moveNo;
  room.timers.turn = setTimeout(() => {
    if (room.status !== 'playing' || room.turn !== turnAt || room.moveNo !== moveAt) return;
    doRoll(room, room.players[room.turn], true);
  }, ms);
}

function beginTurn(room) {
  const p = room.players[room.turn];
  const wait = Math.max(0, room.busyUntil - Date.now());
  room.turnEndsAt = Date.now() + wait + R.TURN_SECONDS * 1000;
  if (p.bot) scheduleAuto(room, wait + 700 + Math.random() * 500);
  else if (!p.connected) scheduleAuto(room, wait + 2500);
  else scheduleAuto(room, wait + R.TURN_SECONDS * 1000);
}

function doRoll(room, p, auto) {
  const roll = 1 + Math.floor(Math.random() * 6);
  const from = p.pos;
  const mv = R.resolve(room.board, from, roll);
  p.pos = mv.to;
  room.moveNo++;
  room.lastMove = { moveNo: room.moveNo, pid: p.id, roll, from, path: mv.path, jump: mv.jump, to: mv.to, auto: !!auto };
  room.busyUntil = Date.now() + R.animMs(mv);
  let text = `${p.name} rolled ${roll}`;
  if (mv.jump && mv.jump.kind === 'ladder') { p.climbs++; text += ` and climbed a ladder 🪜 ${mv.jump.from} → ${mv.jump.to}!`; }
  else if (mv.jump) { p.bites++; text += ` — 🐍 bitten! ${mv.jump.from} → ${mv.jump.to}`; }
  else text += ` → ${mv.to}`;
  kit.addLog(room, { kind: mv.jump ? mv.jump.kind : 'roll', pid: p.id, text });

  if (p.pos === R.GOAL) return finish(room, p);
  if (roll === 6 && room.bonus < R.MAX_BONUS_ROLLS) {
    room.bonus++;
    kit.addLog(room, { kind: 'info', pid: p.id, text: `🎲 A six! ${p.name} rolls again.` });
  } else {
    room.bonus = 0;
    room.turn = (room.turn + 1) % room.players.length;
  }
  beginTurn(room);
  kit.broadcast(room);
}

function finish(room, winner) {
  kit.clearTimers(room);
  room.status = 'ended';
  room.winnerIds = [winner.id];
  kit.addLog(room, { kind: 'win', pid: winner.id, text: `🏆 ${winner.name} reached ${R.GOAL} and wins!` });
  const others = room.players.filter((p) => p !== winner).sort((a, b) => b.pos - a.pos);
  const entries = [{ p: winner, place: 1, won: true, score: winner.pos }];
  let place = 1, last = null;
  others.forEach((p, i) => { if (p.pos !== last) { place = i + 2; last = p.pos; } entries.push({ p, place, won: false, score: p.pos }); });
  kit.report(room, entries, 'First to 100');
  kit.broadcast(room);
}

module.exports = kit.module;
