// Who's the Shark? — social deduction for Tidepool Arcade (Werewolf-style, original sea theme).
// Night: sharks eat, Diver inspects, Medic protects. Day: discuss and vote someone out.
'use strict';
const { makeKit } = require('../../server/roomkit');

const FAST = !!process.env.SHARK_FAST;
const T = (ms) => (FAST ? Math.max(15, ms / 200) : ms); // fast test mode scales every timer evenly
const REVEAL_MS = 9000, NIGHT_MS = 40000, DAWN_MS = 7000, RESULT_MS = 7000;
const DAY_OPTIONS = [60, 90, 120, 180];
const ROLES = {
  shark: { name: 'Shark', icon: '🦈', team: 'sharks', blurb: 'Each night, agree with any other sharks on one diver to eat. By day, blend in and stay hidden.' },
  diver: { name: 'Diver', icon: '🤿', team: 'fish', blurb: 'Each night, check one player in secret: are they a shark or not?' },
  medic: { name: 'Medic', icon: '🩹', team: 'fish', blurb: 'Each night, protect one player from the sharks (but not the same player two nights in a row).' },
  puffer: { name: 'Pufferfish', icon: '🐡', team: 'fish', blurb: 'You puff up and survive the first shark attack on you. You may want to keep that quiet!' },
  fish: { name: 'Fish', icon: '🐟', team: 'fish', blurb: 'No powers — just your wits. Talk, spot the liars and vote the sharks out.' },
};
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sharkCount = (n) => (n <= 6 ? 1 : n <= 10 ? 2 : 3);

const kit = makeKit({
  gameId: 'shark', maxPlayers: 12, bots: true,
  newRoom: () => ({ settings: { dayTime: 90, revealRoles: true, medic: true, diver: true, puffer: true }, phase: null, phaseEndsAt: 0, dayNo: 0, lastNight: null, lastVote: null, winner: null, chat: [], gameNo: 0 }),
  newPlayer: () => ({ role: null, alive: true, vote: undefined, target: null, lastProtect: null, puffed: false, checks: [] }),
  info: (room) => ({ mode: room.status === 'lobby' ? `${room.players.length} players` : room.phase === 'night' ? `Night ${room.dayNo}` : `Day ${room.dayNo}` }),
  publicState(room, forPid) {
    const me = room.players.find((p) => p.id === forPid);
    const ended = room.status === 'ended';
    const iAmShark = me && me.role === 'shark';
    const seeAll = ended || (me && !me.alive && room.status === 'playing');
    return {
      type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
      settings: room.settings, phase: room.phase, phaseEndsAt: room.phaseEndsAt, dayNo: room.dayNo, gameNo: room.gameNo,
      players: room.players.map((p) => {
        const known = p.id === forPid || seeAll || (iAmShark && p.role === 'shark') || (!p.alive && room.settings.revealRoles);
        return {
          id: p.id, name: p.name, avatar: p.avatar, color: p.color, bot: !!p.bot, connected: p.bot || p.connected, alive: p.alive, score: p.score,
          role: known ? p.role : null,
          voted: room.phase === 'day' && p.vote !== undefined, vote: room.phase === 'day' || room.phase === 'result' ? p.vote : undefined,
          sharkPick: iAmShark && p.role === 'shark' && room.phase === 'night' ? p.target : undefined,
          acted: room.phase === 'night' && p.id === forPid ? p.target != null : undefined,
        };
      }),
      me: me ? { role: me.role, alive: me.alive, target: me.target, checks: me.checks, lastProtect: me.lastProtect, puffed: me.puffed } : null,
      roles: ROLES, lastNight: room.lastNight, lastVote: room.lastVote, winner: room.winner,
      chat: room.chat.filter((c) => canSee(room, me, c)).slice(-80),
    };
  },
  onMessage(room, player, msg, ws) {
    if (!player) return;
    const err = (m) => kit.send(ws, { type: 'error', msg: m });
    switch (msg.type) {
      case 'settings': {
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        const s = room.settings;
        if (DAY_OPTIONS.includes(msg.dayTime)) s.dayTime = msg.dayTime;
        for (const k of ['revealRoles', 'medic', 'diver', 'puffer']) if (typeof msg[k] === 'boolean') s[k] = msg[k];
        kit.broadcast(room);
        break;
      }
      case 'start':
        if (room.hostId !== player.id || room.status !== 'lobby') return;
        room.players = room.players.filter((p) => p.bot || p.connected);
        if (room.players.length < 4) return err('Need at least 4 players (5+ is best) — add some bots?');
        startGame(room);
        break;
      case 'night': {
        if (room.phase !== 'night' || !player.alive) return;
        const t = room.players.find((p) => p.id === msg.target && p.alive);
        if (!t) return err('Pick a living player.');
        if (player.role === 'shark' && t.role === 'shark') return err("Sharks don't eat sharks!");
        if (player.role === 'medic' && t.id === player.lastProtect) return err("You can't protect the same player two nights in a row.");
        if (player.role === 'diver' && t.id === player.id) return err('You already know yourself!');
        if (!['shark', 'medic', 'diver'].includes(player.role)) return;
        player.target = t.id;
        if (player.role === 'shark') {
          for (const s of room.players.filter((x) => x.role === 'shark' && x !== player && x.ws)) kit.send(s.ws, { type: 'sharkPick', pid: player.id, target: t.id });
        }
        kit.broadcast(room);
        maybeEndNight(room);
        break;
      }
      case 'vote': {
        if (room.phase !== 'day' || !player.alive) return;
        if (msg.target === null) player.vote = null;
        else { const t = room.players.find((p) => p.id === msg.target && p.alive); if (!t) return; player.vote = t.id; }
        kit.broadcastRaw(room, { type: 'voteCast', pid: player.id, target: player.vote });
        kit.broadcast(room);
        maybeEndDay(room);
        break;
      }
      case 'chat': {
        const text = String(msg.text || '').trim().slice(0, 200);
        if (!text) return;
        let ch = 'all';
        if (room.status === 'playing') {
          if (!player.alive) ch = 'ghost';
          else if (room.phase === 'night') { if (player.role !== 'shark') return err('Shhh — the reef is asleep. Only sharks can whisper at night.'); ch = 'sharks'; }
        }
        pushChat(room, { kind: 'msg', pid: player.id, name: player.name, text, ch });
        kit.broadcast(room);
        break;
      }
      case 'next':
        if (room.hostId !== player.id || room.status !== 'ended') return;
        room.status = 'lobby'; room.phase = null; room.winner = null;
        for (const p of room.players) Object.assign(p, { role: null, alive: true, vote: undefined, target: null, lastProtect: null, puffed: false, checks: [] });
        room.players = room.players.filter((p) => p.bot || p.connected);
        kit.broadcast(room);
        break;
    }
  },
  onLeave(room) { if (room.status === 'playing') { maybeEndNight(room); maybeEndDay(room); } },
});

function canSee(room, me, c) {
  if (c.ch === 'all') return true;
  if (!me) return room.status !== 'playing';
  if (room.status !== 'playing') return true; // after the game everything is public
  if (c.ch === 'ghost') return !me.alive;
  if (c.ch === 'sharks') return me.role === 'shark' || !me.alive;
  if (c.ch === 'private') return c.to === me.id;
  return false;
}
function pushChat(room, c) { room.chat.push({ t: Date.now(), ...c }); if (room.chat.length > 300) room.chat.shift(); }
function narrate(room, text, extra = {}) { pushChat(room, { kind: 'sys', text, ch: 'all', ...extra }); }

function startGame(room) {
  kit.clearTimers(room);
  const n = room.players.length, s = room.settings;
  const roles = Array(sharkCount(n)).fill('shark');
  if (s.diver) roles.push('diver');
  if (s.medic) roles.push('medic');
  if (s.puffer && n >= 7) roles.push('puffer');
  while (roles.length < n) roles.push('fish');
  shuffle(roles);
  room.players.forEach((p, i) => Object.assign(p, { role: roles[i], alive: true, vote: undefined, target: null, lastProtect: null, puffed: false, checks: [] }));
  room.status = 'playing'; room.dayNo = 0; room.winner = null; room.lastNight = null; room.lastVote = null; room.chat = []; room.gameNo++;
  const sc = roles.filter((r) => r === 'shark').length;
  narrate(room, `🌊 ${n} creatures share this reef… but ${sc === 1 ? 'one of them is a shark' : sc + ' of them are sharks'}. Check your secret role!`);
  setPhase(room, 'reveal', REVEAL_MS, () => startNight(room));
}

function setPhase(room, phase, ms, next) {
  clearTimeout(room.timers.phase);
  room.phase = phase; room.phaseEndsAt = Date.now() + T(ms);
  room.timers.phase = setTimeout(next, T(ms));
  kit.broadcastRaw(room, { type: 'phase', phase, dayNo: room.dayNo });
  kit.broadcast(room);
}

const alive = (room) => room.players.filter((p) => p.alive);
const nightActors = (room) => alive(room).filter((p) => ['shark', 'medic', 'diver'].includes(p.role) && (p.bot || p.connected));

function startNight(room) {
  room.dayNo++;
  for (const p of room.players) { p.target = null; p.vote = undefined; }
  narrate(room, `🌙 Night ${room.dayNo} falls. Everyone close your eyes… sharks, choose your prey.`);
  setPhase(room, 'night', NIGHT_MS, () => resolveNight(room));
  for (const b of nightActors(room).filter((p) => p.bot)) room.timers['n' + b.id] = setTimeout(() => botNight(room, b), T(2500 + Math.random() * 6000));
}
function maybeEndNight(room) {
  if (room.phase !== 'night') return;
  const actors = nightActors(room);
  const sharks = actors.filter((p) => p.role === 'shark');
  const others = actors.filter((p) => p.role !== 'shark');
  const sharksAgree = sharks.length > 0 && sharks.every((s) => s.target) && new Set(sharks.map((s) => s.target)).size === 1;
  if (sharksAgree && others.every((p) => p.target)) { clearTimeout(room.timers.phase); room.timers.phase = setTimeout(() => resolveNight(room), T(1500)); }
}
function resolveNight(room) {
  if (room.phase !== 'night') return;
  // sharks: most-picked target (ties broken at random)
  const picks = alive(room).filter((p) => p.role === 'shark' && p.target).map((p) => p.target);
  let victimId = null;
  if (picks.length) {
    const tally = {}; for (const t of picks) tally[t] = (tally[t] || 0) + 1;
    const top = Math.max(...Object.values(tally));
    victimId = shuffle(Object.keys(tally).filter((k) => tally[k] === top))[0];
  }
  const medic = alive(room).find((p) => p.role === 'medic');
  const protectedId = medic ? medic.target : null;
  if (medic) medic.lastProtect = medic.target;
  const diver = alive(room).find((p) => p.role === 'diver');
  if (diver && diver.target) {
    const t = room.players.find((p) => p.id === diver.target);
    diver.checks.push({ id: t.id, name: t.name, shark: t.role === 'shark', night: room.dayNo });
    pushChat(room, { kind: 'private', ch: 'private', to: diver.id, text: `🤿 Your dive reveals: ${t.name} is ${t.role === 'shark' ? 'a 🦈 SHARK!' : 'NOT a shark.'}` });
  }
  let outcome;
  const victim = room.players.find((p) => p.id === victimId);
  if (!victim) outcome = { kind: 'quiet' };
  else if (victim.id === protectedId) outcome = { kind: 'saved', name: victim.name };
  else if (victim.role === 'puffer' && !victim.puffed) { victim.puffed = true; outcome = { kind: 'puffed', name: victim.name }; }
  else { victim.alive = false; outcome = { kind: 'eaten', id: victim.id, name: victim.name, role: room.settings.revealRoles ? victim.role : null }; }
  room.lastNight = { dayNo: room.dayNo, ...outcome };
  const lines = {
    quiet: '☀️ Morning comes… and the reef is calm. Nobody was attacked.',
    saved: `☀️ Morning! The sharks attacked someone… but the Medic patched them up. Everyone survived!`,
    puffed: `☀️ Morning! A shark bit ${outcome.name}… who PUFFED UP and survived! 🐡`,
    eaten: `☀️ Morning… ${outcome.name} was eaten by the sharks!${outcome.role ? ` They were a ${ROLES[outcome.role].icon} ${ROLES[outcome.role].name}.` : ''}`,
  };
  narrate(room, lines[outcome.kind], { event: outcome.kind });
  kit.broadcastRaw(room, { type: 'dawn', ...room.lastNight });
  if (checkWin(room)) return;
  setPhase(room, 'dawn', DAWN_MS, () => startDay(room));
}

function startDay(room) {
  for (const p of room.players) p.vote = undefined;
  narrate(room, `🗳️ Day ${room.dayNo}: talk it out, then vote for who you think is a shark (or skip).`);
  setPhase(room, 'day', room.settings.dayTime * 1000, () => resolveDay(room));
  for (const b of alive(room).filter((p) => p.bot)) room.timers['v' + b.id] = setTimeout(() => botVote(room, b), T(room.settings.dayTime * 1000 * (0.35 + Math.random() * 0.5)));
}
function maybeEndDay(room) {
  if (room.phase !== 'day') return;
  const voters = alive(room).filter((p) => p.bot || p.connected);
  if (voters.length && voters.every((p) => p.vote !== undefined)) { clearTimeout(room.timers.phase); room.timers.phase = setTimeout(() => resolveDay(room), T(2500)); }
}
function resolveDay(room) {
  if (room.phase !== 'day') return;
  const tally = {}; let skips = 0;
  for (const p of alive(room)) { if (p.vote === null || p.vote === undefined) { if (p.vote === null) skips++; continue; } tally[p.vote] = (tally[p.vote] || 0) + 1; }
  const top = Math.max(0, ...Object.values(tally));
  const leaders = Object.keys(tally).filter((k) => tally[k] === top);
  let out = null;
  if (top > 0 && leaders.length === 1 && top > skips) out = room.players.find((p) => p.id === leaders[0]);
  const counts = Object.fromEntries(Object.entries(tally));
  if (out) {
    out.alive = false;
    room.lastVote = { dayNo: room.dayNo, kind: 'out', id: out.id, name: out.name, role: room.settings.revealRoles ? out.role : null, counts, skips };
    narrate(room, `🪝 The reef votes out ${out.name} (${top} vote${top > 1 ? 's' : ''})${room.settings.revealRoles ? ` — they were a ${ROLES[out.role].icon} ${ROLES[out.role].name}!` : '.'}`, { event: 'out' });
  } else {
    room.lastVote = { dayNo: room.dayNo, kind: leaders.length > 1 ? 'tie' : 'skip', counts, skips };
    narrate(room, leaders.length > 1 ? '🤷 A tie! Nobody is voted out today.' : '🤷 The reef decides to skip — nobody is voted out.', { event: 'skip' });
  }
  kit.broadcastRaw(room, { type: 'verdict', ...room.lastVote });
  if (checkWin(room)) return;
  setPhase(room, 'result', RESULT_MS, () => startNight(room));
}

function checkWin(room) {
  const a = alive(room);
  const sharks = a.filter((p) => p.role === 'shark').length, fish = a.length - sharks;
  let winner = null;
  if (sharks === 0) winner = 'fish';
  else if (sharks >= fish) winner = 'sharks';
  if (!winner) return false;
  kit.clearTimers(room);
  room.winner = winner; room.status = 'ended'; room.phase = 'over';
  for (const p of room.players) if (ROLES[p.role].team === winner) p.score += 1;
  kit.report(room, room.players.map((p) => (ROLES[p.role].team === winner ? { p, place: 1, won: true } : { p, won: false })), winner === 'fish' ? 'Fish win' : 'Sharks win');
  narrate(room, winner === 'fish' ? '🐟 Every shark has been caught — the FISH win!' : '🦈 The sharks now rule the reef — SHARKS win!');
  kit.broadcastRaw(room, { type: 'gameOver', winner });
  kit.broadcast(room);
  return true;
}

// ---------- silly bots ----------
function botNight(room, b) {
  if (room.phase !== 'night' || !b.alive) return;
  const pool = alive(room).filter((p) => p !== b);
  let t;
  if (b.role === 'shark') {
    const friend = alive(room).find((p) => p.role === 'shark' && p !== b && p.target);
    t = friend ? room.players.find((p) => p.id === friend.target) : shuffle(pool.filter((p) => p.role !== 'shark'))[0];
  } else if (b.role === 'medic') t = shuffle(alive(room).filter((p) => p.id !== b.lastProtect))[0];
  else if (b.role === 'diver') t = shuffle(pool.filter((p) => !b.checks.some((c) => c.id === p.id)))[0] || pool[0];
  if (!t) return;
  b.target = t.id;
  kit.broadcast(room);
  maybeEndNight(room);
}
function botVote(room, b) {
  if (room.phase !== 'day' || !b.alive) return;
  const pool = alive(room).filter((p) => p !== b && !(b.role === 'shark' && p.role === 'shark'));
  // a diver bot votes for a shark it found; others follow the crowd or pick at random
  const found = b.role === 'diver' && b.checks.find((c) => c.shark && room.players.find((p) => p.id === c.id && p.alive));
  const crowd = {}; for (const p of alive(room)) if (p.vote) crowd[p.vote] = (crowd[p.vote] || 0) + 1;
  const popular = Object.keys(crowd).sort((x, y) => crowd[y] - crowd[x])[0];
  let target = found ? found.id : Math.random() < 0.5 && popular && popular !== b.id && pool.some((p) => p.id === popular) ? popular : (shuffle(pool)[0] || {}).id;
  if (Math.random() < 0.12) target = null;
  b.vote = target ?? null;
  kit.broadcastRaw(room, { type: 'voteCast', pid: b.id, target: b.vote });
  kit.broadcast(room);
  maybeEndDay(room);
}

module.exports = kit.module;
