// Coral Drop — falling sea-gem puzzle. Each player runs their own board in the browser; the server shares a
// seed (same gem order for everyone), relays mini-boards, routes sand attacks and decides placings.
'use strict';
const { makeKit } = require('../../server/roomkit');

const kit = makeKit({
  gameId: 'coraldrop', maxPlayers: 6, bots: false,
  newRoom: () => ({ seed: 0, startAt: 0, winnerIds: [], placeNext: 0, game: 0 }),
  newPlayer: () => ({ alive: false, cells: '', boardScore: 0, place: 0, sent: 0, chains: 0 }),
  info: (room) => ({ mode: room.players.length > 1 ? 'Versus' : 'Solo' }),
  publicState(room, forPid) {
    const me = room.players.find((p) => p.id === forPid);
    return {
      type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
      players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, connected: p.connected, alive: p.alive, score: p.boardScore, place: p.place, sent: p.sent, best: p.score })),
      seed: room.seed, startAt: room.startAt, game: room.game, winnerIds: room.winnerIds, log: room.log.slice(-20),
    };
  },
  onMessage(room, player, msg) {
    if (!player) return;
    switch (msg.type) {
      case 'start':
        if (room.hostId !== player.id || room.status === 'playing') return;
        room.players = room.players.filter((p) => p.connected);
        room.game++;
        room.seed = (Math.random() * 2 ** 31) | 0;
        room.startAt = Date.now() + 3500;
        room.winnerIds = [];
        room.placeNext = room.players.length;
        for (const p of room.players) { p.alive = true; p.cells = ''; p.boardScore = 0; p.place = 0; p.sent = 0; p.chains = 0; }
        room.status = 'playing';
        room.log = [];
        kit.addLog(room, { kind: 'info', text: room.players.length > 1 ? `Versus! ${room.players.length} divers — last one standing wins.` : 'Solo dive — how deep can you go?' });
        clearInterval(room.timers.tick);
        room.timers.tick = setInterval(() => {
          kit.broadcastRaw(room, { type: 'boards', boards: room.players.map((p) => ({ id: p.id, cells: p.cells, score: p.boardScore, alive: p.alive })) });
        }, 350);
        kit.broadcast(room);
        break;
      case 'board':
        if (room.status !== 'playing' || !player.alive) return;
        if (typeof msg.cells === 'string' && msg.cells.length <= 100) player.cells = msg.cells;
        if (Number.isFinite(msg.score)) player.boardScore = Math.max(0, Math.min(1e9, msg.score | 0));
        break;
      case 'attack': {
        if (room.status !== 'playing' || !player.alive) return;
        const n = Math.max(0, Math.min(30, msg.n | 0));
        if (!n) return;
        const targets = room.players.filter((p) => p !== player && p.alive);
        if (!targets.length) return;
        // target the leader most of the time — keeps it competitive
        const t = Math.random() < 0.6 ? targets.slice().sort((a, b) => b.boardScore - a.boardScore)[0] : targets[Math.floor(Math.random() * targets.length)];
        player.sent += n; player.chains = Math.max(player.chains, msg.chain | 0);
        kit.send(t.ws, { type: 'garbage', n, from: player.id });
        kit.broadcastRaw(room, { type: 'attackFx', from: player.id, to: t.id, n });
        if (n >= 6) kit.addLog(room, { kind: 'attack', pid: player.id, text: `🌊 ${player.name} buries ${t.name} under ${n} sand!` });
        break;
      }
      case 'dead': {
        if (room.status !== 'playing' || !player.alive) return;
        player.alive = false;
        if (Number.isFinite(msg.score)) player.boardScore = msg.score | 0;
        player.place = room.placeNext--;
        player.score = Math.max(player.score, player.boardScore);
        kit.addLog(room, { kind: 'out', pid: player.id, text: `💥 ${player.name} topped out (${ordinal(player.place)})` });
        checkEnd(room);
        kit.broadcast(room);
        break;
      }
      case 'next':
        if (room.hostId !== player.id || room.status !== 'ended') return;
        room.status = 'lobby';
        room.players = room.players.filter((p) => p.connected);
        kit.broadcast(room);
        break;
    }
  },
  onLeave(room, p) {
    if (room.status === 'playing' && p.alive) { p.alive = false; p.place = room.placeNext--; checkEnd(room); }
  },
});

const ordinal = (n) => n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n] || 'th');

function checkEnd(room) {
  const alive = room.players.filter((p) => p.alive);
  const versus = room.players.length > 1;
  if ((versus && alive.length <= 1) || (!versus && alive.length === 0)) {
    for (const p of alive) { p.alive = false; p.place = 1; p.score = Math.max(p.score, p.boardScore); }
    room.status = 'ended';
    clearInterval(room.timers.tick);
    const first = room.players.find((p) => p.place === 1);
    room.winnerIds = first ? [first.id] : [];
    if (versus) kit.report(room, room.players.map((p) => ({ p, place: p.place, score: p.boardScore })), 'Versus');
    kit.addLog(room, { kind: 'win', text: versus ? `🏆 ${first ? first.name : '?'} is the last diver standing!` : `🌊 Dive over — score ${room.players[0] ? room.players[0].boardScore : 0}` });
    kit.broadcastRaw(room, { type: 'boards', boards: room.players.map((p) => ({ id: p.id, cells: p.cells, score: p.boardScore, alive: p.alive })) });
  }
}

module.exports = kit.module;
