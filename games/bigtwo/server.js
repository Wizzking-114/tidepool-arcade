// Big Two — game module for Tidepool Arcade: seats, bots, tricks, rounds and penalty scoring.
'use strict';
const cleanUid = (u, fallback) => (typeof u === 'string' && /^[a-z0-9]{6,40}$/i.test(u) ? u : fallback);
const crypto = require('crypto');
const B = require('./shared/rules');

let hub = null;
const rooms = new Map();
const COLORS = ['#ff7a8a', '#4fd1c5', '#f6c453', '#9f7aea'];
const BOT_NAMES = [['Captain Crab', '🦀'], ['Sir Squid', '🦑'], ['Turtle Tess', '🐢'], ['Puffy', '🐡'], ['Lady Lobster', '🦞'], ['Jelly Joe', '🪼']];

function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function addLog(room, entry) { room.log.push({ t: Date.now(), ...entry }); if (room.log.length > 80) room.log.shift(); }

function roomInfo(room) {
  const host = room.players.find((p) => p.id === room.hostId);
  return { game: 'bigtwo', code: room.code, status: room.status === 'lobby' ? 'lobby' : room.status === 'ended' ? 'ended' : 'playing',
    players: room.players.filter((p) => !p.bot && p.connected).length, max: B.MAX_SEATS, host: host ? host.name : null, mode: `${room.maxRounds} rounds` };
}

function createRoom() {
  const room = {
    code: hub.newCode(), players: [], spectators: new Set(), hostId: null, status: 'lobby',
    turn: 0, table: null, trick: [], lastPlayPid: null, passes: 0, round: 0, maxRounds: 5, startCard: null, firstPlay: false,
    log: [], timer: null, botTimer: null, turnEndsAt: 0, results: null, moveNo: 0, lastMove: null, winnerIds: [], created: Date.now(), nextLeader: null,
    twistsOn: true, twist: null, lastTwist: null, dir: 1, lastTrickWinner: null,
  };
  rooms.set(room.code, room);
  hub.register(room.code, 'bigtwo', () => roomInfo(room));
  return room;
}

function publicState(room, forPid) {
  const me = room.players.find((p) => p.id === forPid);
  const cur = room.players[room.turn];
  return {
    type: 'state', now: Date.now(), code: room.code, status: room.status, hostId: room.hostId, you: forPid, spectator: !me,
    players: room.players.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, bot: !!p.bot, connected: p.bot || p.connected,
      cards: p.hand.length, score: p.score, passed: !!p.passed, streak: p.streak || 0,
      missionsDone: (p.missions || []).filter((m) => m.done).length, missionCount: (p.missions || []).length,
      missions: room.status === 'ended' ? p.missions || [] : undefined })),
    myMissions: me ? me.missions || [] : [], twist: room.twist, twistsOn: room.twistsOn, dir: room.dir,
    hand: me ? me.hand : [], table: room.table, trick: (room.trick || []).slice(-4), lastPlayPid: room.lastPlayPid,
    turnPid: room.status === 'playing' && cur ? cur.id : null, leading: !room.table || room.table.pid === (cur && cur.id),
    startCard: room.firstPlay ? room.startCard : null, round: room.round, maxRounds: room.maxRounds,
    turnEndsAt: room.turnEndsAt, turnSeconds: turnSecs(room), log: room.log.slice(-30), results: room.results, moveNo: room.moveNo, lastMove: room.lastMove, winnerIds: room.winnerIds,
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

// ---------- secret missions ----------
const MISSIONS = [
  { id: 'bomb', text: 'Drop a 💣 bomb (Four of a Kind or Straight Flush)', pts: 25 },
  { id: 'fullhouse', text: 'Play a Full House', pts: 15 },
  { id: 'flush', text: 'Play a Flush', pts: 12 },
  { id: 'straight', text: 'Play a Straight', pts: 10 },
  { id: 'triple', text: 'Play a Triple', pts: 10 },
  { id: 'pair2', text: 'Play a pair of 2s', pts: 20 },
  { id: 'over2', text: 'Beat a 2 with a bigger 2', pts: 15 },
  { id: 'finish2', text: 'Win a round with a 2 in your final play', pts: 20 },
  { id: 'streak3', text: 'Win 3 tricks in a row', pts: 20 },
  { id: 'winround', text: 'Win a round', pts: 10 },
  { id: 'nopass', text: 'Win a round without passing once', pts: 25 },
];
const MISSION_BY_ID = Object.fromEntries(MISSIONS.map((m) => [m.id, m]));
function dealMissions(p) {
  p.missions = B.shuffle(MISSIONS.slice()).slice(0, 2).map((m) => ({ id: m.id, text: m.text, pts: m.pts, done: false }));
}
function completeMission(room, p, id) {
  const m = (p.missions || []).find((x) => x.id === id && !x.done);
  if (!m) return;
  m.done = true;
  send(p.ws, { type: 'mission', text: m.text, pts: m.pts });
  broadcastRaw(room, { type: 'missionOther', pid: p.id }, p.ws);
  addLog(room, { kind: 'mission', pid: p.id, text: `🎯 ${p.name} completed a secret mission!` });
}
const rev = (room) => !!room.twist && room.twist.kind === 'revolution';
const turnSecs = (room) => (room.twist && room.twist.kind === 'speed' ? B.SPEED_SECONDS : B.TURN_SECONDS);

function pickTwist(room) {
  if (!room.twistsOn) { room.twist = null; room.dir = 1; return; }
  const kinds = Object.keys(B.TWISTS).filter((k) => k !== room.lastTwist);
  const kind = process.env.BIGTWO_TWIST || kinds[Math.floor(Math.random() * kinds.length)];
  room.lastTwist = kind;
  const t = B.TWISTS[kind];
  room.twist = { kind, name: t.name, icon: t.icon, desc: t.desc };
  if (kind === 'lucky') { room.twist.suit = Math.floor(Math.random() * 4); room.twist.desc = `Every ${B.SUITS[room.twist.suit]} card you play is worth +1 point.`; }
  room.dir = kind === 'reverse' ? -1 : 1;
  addLog(room, { kind: 'twist', text: `${t.icon} Round twist: ${t.name} — ${room.twist.desc}` });
}

function leaderboardPlaces(players) {
  const sorted = players.slice().sort((a, b) => b.score - a.score);
  let place = 0, last = null;
  return sorted.map((p, i) => { if (p.score !== last) { place = i + 1; last = p.score; } return { uid: p.uid, name: p.name, avatar: p.avatar, bot: !!p.bot, place, score: p.score }; });
}

// ---------- rounds ----------
function dealRound(room) {
  room.round++;
  const d = B.shuffle(B.deck());
  pickTwist(room);
  for (const p of room.players) { p.hand = B.sortHand(d.splice(0, B.HAND_SIZE), false, rev(room)); p.passed = false; p.streak = 0; p.passCount = 0; }
  if (process.env.BIGTWO_RIG === 'bomb') { // test hook: first human gets four 5s
    const h = room.players.find((x) => !x.bot);
    if (h) { const fives = [8, 9, 10, 11]; for (const x of room.players) x.hand = x.hand.filter((c) => !fives.includes(c)); const pool = B.deck().filter((c) => !fives.includes(c) && !room.players.some((x) => x.hand.includes(c))); h.hand = [...fives, ...h.hand.slice(0, 9)]; for (const x of room.players) while (x.hand.length < 13) x.hand.push(pool.pop()); for (const x of room.players) x.hand = B.sortHand(x.hand, false, rev(room)); }
  }
  room.lastTrickWinner = null;
  room.table = null; room.trick = []; room.lastPlayPid = null; room.passes = 0; room.results = null; room.lastMove = null;
  // first round (or no previous winner): lowest dealt card starts and must be played
  if (room.round === 1 || !room.nextLeader || !room.players.some((p) => p.id === room.nextLeader)) {
    const all = room.players.flatMap((p) => p.hand);
    const low = all.reduce((a, c) => (B.value(c, rev(room)) < B.value(a, rev(room)) ? c : a), all[0]);
    room.startCard = low; room.firstPlay = true;
    room.turn = room.players.findIndex((p) => p.hand.includes(low));
    addLog(room, { kind: 'info', text: `Round ${room.round}: ${room.players[room.turn].name} has ${B.label(low)} and starts.` });
  } else {
    room.startCard = null; room.firstPlay = false;
    room.turn = room.players.findIndex((p) => p.id === room.nextLeader);
    addLog(room, { kind: 'info', text: `Round ${room.round}: last winner ${room.players[room.turn].name} leads.` });
  }
  room.status = 'playing';
  beginTurn(room);
}

function startMatch(room) {
  for (const p of room.players) { p.score = 0; dealMissions(p); }
  room.round = 0; room.lastTwist = null; room.nextLeader = null; room.winnerIds = []; room.log = [];
  dealRound(room);
}

function beginTurn(room) {
  clearTimeout(room.timer); clearTimeout(room.botTimer);
  const p = room.players[room.turn];
  room.turnEndsAt = Date.now() + turnSecs(room) * 1000;
  if (p.bot || !p.connected) {
    room.botTimer = setTimeout(() => botMove(room, p), process.env.BIGTWO_FAST ? 20 : p.bot ? 900 + Math.random() * 900 : 1500);
  } else {
    room.timer = setTimeout(() => { if (room.players[room.turn] === p && room.status === 'playing') { addLog(room, { kind: 'pass', pid: p.id, text: `${p.name} ran out of time.` }); botMove(room, p, true); } }, turnSecs(room) * 1000 + 300);
  }
}

function leadingFor(room, p) { return !room.table || room.table.pid === p.id; }

function advance(room) {
  const n = room.players.length;
  room.turn = (room.turn + room.dir + n) % n;
  const p = room.players[room.turn];
  if (room.table && room.table.pid === p.id) {
    // trick won: streaks
    if (room.lastTrickWinner === p.id) p.streak = (p.streak || 1) + 1; else { for (const x of room.players) x.streak = 0; p.streak = 1; }
    room.lastTrickWinner = p.id;
    let hot = 0;
    if (p.streak >= 2) { hot = Math.min(6, 2 * (p.streak - 1)); p.score += hot; addLog(room, { kind: 'hot', pid: p.id, text: `🔥 ${p.name} is on a hot hand — ${p.streak} tricks in a row (+${hot})` }); }
    if (p.streak >= 3) completeMission(room, p, 'streak3');
    // everyone else passed: trick over, this player leads fresh
    room.table = null; room.trick = []; room.passes = 0;
    for (const x of room.players) x.passed = false;
    addLog(room, { kind: 'trick', pid: p.id, text: `Everyone passed — ${p.name} leads.` });
    broadcastRaw(room, { type: 'trick', pid: p.id, streak: p.streak, hot });
  }
  beginTurn(room);
}

function doPlay(room, p, cards) {
  const hand = new Set(p.hand);
  if (!cards.length || cards.some((c) => !hand.has(c)) || new Set(cards).size !== cards.length) return 'Those cards are not in your hand.';
  const combo = B.classify(cards, rev(room));
  if (!combo) return "That's not a valid Big Two hand.";
  if (room.firstPlay && !cards.includes(room.startCard)) return `The first play must include ${B.label(room.startCard)}.`;
  const lead = leadingFor(room, p);
  if (!lead) {
    if (combo.n !== room.table.n && !combo.bomb) return `You must play ${room.table.n} card${room.table.n > 1 ? 's' : ''} (${room.table.name.toLowerCase().includes('pair') ? 'a pair' : room.table.n === 5 ? 'a five-card hand' : room.table.n === 3 ? 'a triple' : 'a single'}).`;
    if (!B.beats(combo, room.table)) return `That doesn't beat ${room.table.name}.${rev(room) ? ' It\'s a Revolution round — 3 is the highest card and 2 is the lowest!' : ''}`;
  }
  const prevTable = room.table;
  const bombed = combo.bomb && prevTable && prevTable.pid !== p.id;
  p.hand = p.hand.filter((c) => !cards.includes(c));
  // lucky suit
  let lucky = 0;
  if (room.twist && room.twist.kind === 'lucky') { lucky = cards.filter((c) => B.suitOf(c) === room.twist.suit).length; p.score += lucky; }
  // missions
  if (combo.bomb) completeMission(room, p, 'bomb');
  if (['fullhouse', 'flush', 'straight', 'triple'].includes(combo.type)) completeMission(room, p, combo.type);
  if (combo.type === 'pair' && cards.every((c) => B.rankOf(c) === 12)) completeMission(room, p, 'pair2');
  if (combo.type === 'single' && prevTable && prevTable.n === 1 && B.rankOf(prevTable.cards[0]) === 12 && B.rankOf(cards[0]) === 12) completeMission(room, p, 'over2');
  if (bombed) {
    const victim = room.players.find((x) => x.id === prevTable.pid);
    addLog(room, { kind: 'bomb', pid: p.id, text: `💣 ${p.name} BOMBED ${victim ? victim.name : 'the table'} with ${combo.name}!` });
    broadcastRaw(room, { type: 'bomb', pid: p.id, victim: prevTable.pid });
  }
  room.table = { cards: cards.slice().sort((a, b) => B.value(a, rev(room)) - B.value(b, rev(room))), pid: p.id, type: combo.type, n: combo.n, key: combo.key, name: combo.name };
  room.trick.push({ pid: p.id, cards: room.table.cards, name: combo.name, type: combo.type });
  room.lastPlayPid = p.id; room.passes = 0; room.firstPlay = false;
  for (const x of room.players) x.passed = false;
  room.moveNo++;
  room.lastMove = { moveNo: room.moveNo, pid: p.id, kind: 'play', name: combo.name, type: combo.type, cards: room.table.cards, bomb: !!bombed, lucky };
  addLog(room, { kind: 'play', pid: p.id, text: `${p.name}: ${combo.name}${combo.n > 1 ? ' (' + room.table.cards.map(B.label).join(' ') + ')' : ''}` });
  if (p.hand.length === 1) { addLog(room, { kind: 'warn', pid: p.id, text: `⚠ ${p.name} has ONE card left!` }); broadcastRaw(room, { type: 'lastCard', pid: p.id }); }
  if (p.hand.length === 0) { if (cards.some((c) => B.rankOf(c) === 12)) completeMission(room, p, 'finish2'); return endRound(room, p), null; }
  advance(room);
  broadcast(room);
  return null;
}

function doPass(room, p) {
  if (leadingFor(room, p)) return "You're leading — you have to play something.";
  p.passed = true; room.passes++; p.passCount = (p.passCount || 0) + 1;
  room.moveNo++;
  room.lastMove = { moveNo: room.moveNo, pid: p.id, kind: 'pass' };
  addLog(room, { kind: 'pass', pid: p.id, text: `${p.name} passes.` });
  advance(room);
  broadcast(room);
  return null;
}

function endRound(room, winner) {
  clearTimeout(room.timer); clearTimeout(room.botTimer);
  let pot = 0;
  const rows = room.players.map((p) => {
    const mult = room.twist && room.twist.kind === 'double' ? 2 : 1;
    const left = p.hand.length, pen = p === winner ? 0 : B.penalty(left) * mult;
    pot += pen; p.score -= pen;
    return { id: p.id, left, penalty: pen, hand: p.hand.slice() };
  });
  winner.score += pot;
  rows.find((r) => r.id === winner.id).gain = pot;
  room.nextLeader = winner.id;
  completeMission(room, winner, 'winround');
  if (!winner.passCount) completeMission(room, winner, 'nopass');
  room.results = { round: room.round, winner: winner.id, rows };
  addLog(room, { kind: 'win', pid: winner.id, text: `🏆 ${winner.name} wins round ${room.round} and collects +${pot}!` });
  if (room.round >= room.maxRounds) {
    room.status = 'ended';
    for (const x of room.players) {
      const pts = (x.missions || []).filter((m) => m.done).reduce((a, m) => a + m.pts, 0);
      if (pts) { x.score += pts; addLog(room, { kind: 'mission', pid: x.id, text: `🎯 ${x.name}'s missions pay out +${pts}!` }); }
    }
    const best = Math.max(...room.players.map((p) => p.score));
    room.winnerIds = room.players.filter((p) => p.score === best).map((p) => p.id);
    if (hub.report) hub.report('bigtwo', leaderboardPlaces(room.players), `${room.maxRounds} rounds`);
    addLog(room, { kind: 'win', text: `👑 Match over — ${room.players.filter((p) => room.winnerIds.includes(p.id)).map((p) => p.name).join(' & ')} wins with ${best}!` });
  } else room.status = 'roundEnd';
  broadcast(room);
  // bots-only rooms or AFK hosts shouldn't stall: auto next round after a while
  if (room.status === 'roundEnd') {
    clearTimeout(room.nextTimer);
    room.nextTimer = setTimeout(() => { if (room.status === 'roundEnd') { dealRound(room); broadcast(room); } }, 25000);
  }
}

// ---------- bots (also used for timeouts and disconnected players) ----------
function botChoose(room, p) {
  const lead = leadingFor(room, p);
  const must = room.firstPlay ? room.startCard : null;
  const plays = B.legalPlays(p.hand, lead ? null : room.table, must, rev(room));
  if (!plays.length) return null;
  const win = plays.find((x) => x.cards.length === p.hand.length);
  if (win) return win;
  const danger = room.players.some((x) => x !== p && x.hand.length === 1);
  if (lead) {
    const low = p.hand.reduce((a, c) => (B.value(c, rev(room)) < B.value(a, rev(room)) ? c : a), p.hand[0]);
    const withLow = plays.filter((x) => x.cards.includes(low));
    const pref = (t) => withLow.filter((x) => x.type === t || (t === 'five' && x.n === 5 && x.key < 400));
    const pick = pref('five')[0] || pref('triple')[0] || pref('pair')[0] || withLow[0] || plays[0];
    if (danger && pick.n === 1) return plays.filter((x) => x.n === 1).pop(); // don't feed a single to someone on their last card
    return pick;
  }
  const nonBomb = plays.filter((x) => !x.bomb || room.table.n === 5);
  const bombs = plays.filter((x) => x.bomb && room.table.n !== 5);
  const threat = room.players.some((x) => x !== p && x.hand.length <= 2);
  if (!nonBomb.length) return bombs.length && (threat || p.hand.length <= 7 || Math.random() < 0.35) ? bombs[0] : null;
  if (danger && room.table.n === 1) return nonBomb[nonBomb.length - 1];
  const cheap = nonBomb[0];
  // hold 2s unless the hand is getting small
  if (cheap.cards.some((c) => B.value(c, rev(room)) >= 48) && p.hand.length > 5 && Math.random() < 0.6) return null;
  return cheap;
}

function botMove(room, p, timedOut) {
  if (room.status !== 'playing' || room.players[room.turn] !== p) return;
  const choice = botChoose(room, p);
  if (choice) doPlay(room, p, choice.cards);
  else if (!leadingFor(room, p)) doPass(room, p);
  else doPlay(room, p, [p.hand.reduce((a, c) => (B.value(c, rev(room)) < B.value(a, rev(room)) ? c : a), p.hand[0])]);
  if (timedOut) broadcast(room);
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
        const name = who.name || String(msg.name || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Player';
        const pid = typeof msg.pid === 'string' && msg.pid.length <= 40 ? msg.pid : crypto.randomUUID();
        ws.room = r; ws.pid = pid;
        let p = r.players.find((x) => x.id === pid);
        if (p) {
          if (p.ws && p.ws !== ws) try { p.ws.close(); } catch {}
          p.ws = ws; p.connected = true; p.name = name; p.uid = (who.uid || pid);
          if (!r.hostId || !r.players.some((x) => x.id === r.hostId && !x.bot && x.connected)) r.hostId = p.id; // rejoining player takes over an empty host seat
        } else if (r.status === 'lobby' && r.players.length < B.MAX_SEATS) {
          const used = new Set(r.players.map((x) => x.color));
          const avatar = typeof msg.avatar === 'string' && hub.avatars.includes(msg.avatar) && !r.players.some((x) => x.avatar === msg.avatar) ? msg.avatar : ['🐠', '🐙', '🐬', '🦭'][r.players.length];
          p = { id: pid, uid: (who.uid || pid), name, avatar, color: COLORS.find((c) => !used.has(c)), bot: false, connected: true, ws, hand: [], score: 0, passed: false };
          r.players.push(p);
          if (!r.hostId) r.hostId = pid;
          addLog(r, { kind: 'info', text: `${name} sat down.` });
        } else {
          r.spectators.add(ws);
          send(ws, { type: 'toast', msg: r.status === 'lobby' ? 'Table is full — you are watching.' : 'Game in progress — you are watching.' });
        }
        send(ws, { type: 'joined', code: r.code, pid });
        broadcast(r);
        break;
      }
      case 'settings': {
        if (!room || !player || room.hostId !== player.id || room.status !== 'lobby') return;
        if (B.ROUND_OPTIONS.includes(msg.rounds)) room.maxRounds = msg.rounds;
        if (typeof msg.twists === 'boolean') room.twistsOn = msg.twists;
        if (msg.addBot && room.players.length < B.MAX_SEATS) {
          const used = new Set(room.players.map((x) => x.name));
          const [bn, ba] = BOT_NAMES.find(([n]) => !used.has(n));
          const usedC = new Set(room.players.map((x) => x.color));
          room.players.push({ id: 'bot-' + crypto.randomUUID().slice(0, 8), name: bn, avatar: ba, color: COLORS.find((c) => !usedC.has(c)), bot: true, connected: true, ws: null, hand: [], score: 0, passed: false });
          addLog(room, { kind: 'info', text: `🤖 ${bn} joined the table.` });
        }
        if (msg.removeBot) room.players = room.players.filter((x) => !(x.bot && x.id === msg.removeBot));
        broadcast(room);
        break;
      }
      case 'start':
        if (!room || !player || room.hostId !== player.id || room.status !== 'lobby') return;
        room.players = room.players.filter((p) => p.bot || p.connected);
        if (room.players.length < 2) return send(ws, { type: 'error', msg: 'Need at least 2 seats filled — add a bot?' });
        startMatch(room);
        broadcast(room);
        break;
      case 'play':
      case 'pass': {
        if (!room || !player || room.status !== 'playing') return;
        if (room.players[room.turn] !== player) return send(ws, { type: 'error', msg: 'Wait for your turn.' });
        const err = msg.type === 'play' ? doPlay(room, player, (Array.isArray(msg.cards) ? msg.cards : []).map((c) => c | 0).slice(0, 5)) : doPass(room, player);
        if (err) send(ws, { type: 'error', msg: err });
        break;
      }
      case 'next':
        if (!room || !player || room.hostId !== player.id) return;
        if (room.status === 'roundEnd') { clearTimeout(room.nextTimer); dealRound(room); broadcast(room); }
        else if (room.status === 'ended') {
          room.status = 'lobby'; room.results = null; room.table = null; room.round = 0;
          for (const p of room.players) { p.hand = []; p.score = 0; p.passed = false; p.missions = []; p.streak = 0; }
          room.twist = null; room.dir = 1;
          room.players = room.players.filter((p) => p.bot || p.connected);
          addLog(room, { kind: 'info', text: 'Back to the lobby for a rematch.' });
          broadcast(room);
        }
        break;
      case 'react': {
        if (!room || !player) return;
        const emoji = ['👏', '🔥', '😮', '😂', '😭', '💀'].includes(msg.emoji) ? msg.emoji : null;
        if (emoji) broadcastRaw(room, { type: 'react', pid: player.id, emoji });
        break;
      }
    }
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
    // a disconnected player's turn is taken by autopilot after a short grace period
    if (room.status === 'playing' && room.players[room.turn] === p) { clearTimeout(room.timer); room.botTimer = setTimeout(() => { if (!p.connected) botMove(room, p, true); }, 8000); }
    broadcast(room);
  });
}

setInterval(() => {
  for (const [code, r] of rooms) {
    const anyone = r.players.some((p) => !p.bot && p.connected) || r.spectators.size;
    if (anyone) { r.emptySince = 0; continue; }
    if (!r.emptySince) r.emptySince = Date.now();
    if (Date.now() - r.emptySince > 3 * 60 * 1000) { clearTimeout(r.timer); clearTimeout(r.botTimer); clearTimeout(r.nextTimer); rooms.delete(code); hub.unregister(code); }
  }
}, 30 * 1000);

module.exports = { id: 'bigtwo', init(h) { hub = h; }, handleConnection };
