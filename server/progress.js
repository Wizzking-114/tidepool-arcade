// Player progression: Shells (currency + XP), Reef Level, daily Tide missions, play streak and Reef Cup trophies.
// Every finished match feeds in through record(). Same storage as the leaderboard: Upstash when configured,
// otherwise data/progress.json.
'use strict';
const fs = require('fs');
const path = require('path');

const KEY = 'tidepool:progress:v1';
const FILE = path.join(__dirname, '..', 'data', 'progress.json');
const UP_URL = process.env.UPSTASH_REDIS_REST_URL, UP_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const storage = UP_URL && UP_TOKEN ? 'upstash' : 'file';

// ---------- tuning ----------
const TZ_OFFSET_H = 8; // the "day" flips at midnight Brunei time (UTC+8)
const MAX_LEVEL = 50;
const SHELLS = { play: 5, win: 10, second: 6, third: 3, friends: 5, crowd: 3 }; // crowd = 4+ real players
const SOLO_PAID_PER_DAY = 10; // matches without another real player still pay, but only the first 10 a day
const MISSION_REWARD = 25, ALL_MISSIONS_BONUS = 50;
const STREAK_SHELLS = 5, STREAK_SHELLS_MAX_DAYS = 7; // first match of the day pays 5 x streak days (up to 35)
const CUP_REWARD = { 1: 200, 2: 100, 3: 50 };
const TITLES = [[50, 'Legend of the Reef'], [40, 'Leviathan'], [30, 'Deep Diver'], [20, 'Tide Turner'], [15, 'Coral Captain'], [10, 'Reef Rover'], [5, 'Minnow'], [1, 'Plankton']];

// ---------- time helpers ----------
const dayKey = (t = Date.now()) => new Date(t + TZ_OFFSET_H * 3600000).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
function msToNextDay(t = Date.now()) { const local = t + TZ_OFFSET_H * 3600000; return 86400000 - (local % 86400000); }

// ---------- levels ----------
// reaching level L needs 25·L·(L−1) XP: L2 = 50, L5 = 500, L10 = 2 250, L20 = 9 500, L50 = 61 250
const xpFor = (L) => 25 * L * (L - 1);
function levelOf(xp) {
  const L = Math.min(MAX_LEVEL, Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * Math.max(0, xp)) / 25)) / 2)));
  return { level: L, title: TITLES.find(([min]) => L >= min)[1], from: xpFor(L), to: L >= MAX_LEVEL ? null : xpFor(L + 1) };
}

// ---------- daily missions ----------
// Everyone gets the same three missions each day, so friends can chase them together.
const GAME_NAMES = {};
const POOL_EASY = [
  { id: 'play3', text: 'Play 3 matches', target: 3, count: () => 1 },
  { id: 'friends2', text: 'Play 2 matches with friends', target: 2, count: (c) => (c.humans >= 2 ? 1 : 0) },
];
const POOL_MID = [
  { id: 'win2', text: 'Win 2 matches', target: 2, count: (c) => (c.won ? 1 : 0) },
  { id: 'podium3', text: 'Finish in the top 3 three times', target: 3, count: (c) => (c.won || (c.place && c.place <= 3) ? 1 : 0) },
  { id: 'variety3', text: 'Play 3 different games', target: 3, count: (c, st) => (st.games.includes(c.game) ? 0 : 1) },
  { id: 'crowd1', text: 'Play a match with 4+ real players', target: 1, count: (c) => (c.humans >= 4 ? 1 : 0) },
];
const gameMission = (g, kind) => (kind === 'win'
  ? { id: 'win-' + g, text: `Win a match of ${GAME_NAMES[g] || g}`, target: 1, game: g, count: (c) => (c.game === g && c.won ? 1 : 0) }
  : { id: 'play-' + g, text: `Play 2 matches of ${GAME_NAMES[g] || g}`, target: 2, game: g, count: (c) => (c.game === g ? 1 : 0) });

function hash(s) { let h = 2166136261; for (const ch of s) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const missionCache = new Map();
function missionsFor(day) {
  if (missionCache.has(day)) return missionCache.get(day);
  const h = hash('tides:' + day), ids = Object.keys(GAME_NAMES);
  const list = [
    POOL_EASY[h % POOL_EASY.length],
    POOL_MID[(h >>> 4) % POOL_MID.length],
    gameMission(ids[(h >>> 9) % Math.max(1, ids.length)], (h >>> 14) % 2 ? 'win' : 'play'),
  ];
  missionCache.clear(); missionCache.set(day, list);
  return list;
}

// ---------- storage ----------
let data = { players: {}, cups: {} }; // cups: week -> true once that week's trophies were handed out
let dirty = false, loaded = false;
(async function load() {
  try {
    if (storage === 'upstash') {
      const r = await fetch(`${UP_URL}/get/${encodeURIComponent(KEY)}`, { headers: { Authorization: `Bearer ${UP_TOKEN}` } });
      const j = await r.json();
      if (j.result) data = JSON.parse(j.result);
    } else if (fs.existsSync(FILE)) data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) { console.warn('Progress load failed:', e.message); }
  data.players = data.players || {}; data.cups = data.cups || {};
  loaded = true;
  console.log(`Progress: ${Object.keys(data.players).length} players loaded (storage: ${storage})`);
})();
async function save() {
  if (!dirty) return;
  dirty = false;
  const body = JSON.stringify(data);
  try {
    if (storage === 'upstash') await fetch(`${UP_URL}/set/${encodeURIComponent(KEY)}`, { method: 'POST', headers: { Authorization: `Bearer ${UP_TOKEN}` }, body });
    else { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE + '.tmp', body); fs.renameSync(FILE + '.tmp', FILE); }
  } catch (e) { dirty = true; console.warn('Progress save failed:', e.message); }
}
setInterval(save, 5000).unref();

let stats = null; // set by init() — used for Reef Cup results
const listeners = new Set();
const news = new Map(); // uid -> [{ id, t, ... }] recent rewards, for toasts in game pages (memory only)
let newsId = 0;

function init(opts) { stats = opts.stats; for (const g of opts.games) GAME_NAMES[g.id] = g.name; missionCache.clear(); }

function player(uid, name, avatar) {
  const p = data.players[uid] || (data.players[uid] = { xp: 0, shells: 0, cups: { 1: 0, 2: 0, 3: 0 }, trophies: [], streak: { count: 0, best: 0, last: null, freezeWeek: null }, today: null });
  if (name) p.name = name; if (avatar) p.avatar = avatar;
  return p;
}
function today(p, day) {
  if (!p.today || p.today.day !== day) p.today = { day, progress: {}, done: [], games: [], soloPaid: 0, bonus: false };
  return p.today;
}
function pushNews(uid, item) {
  const list = news.get(uid) || []; list.push({ id: ++newsId, t: Date.now(), ...item });
  news.set(uid, list.slice(-10));
}
function give(p, amount) { p.xp += amount; p.shells += amount; }

// Hand out last week's Reef Cup trophies once the new week has started.
function settleCups() {
  if (!loaded || !stats || !stats.isLoaded()) return;
  const last = stats.weekKey(new Date(Date.now() - 7 * 86400000));
  if (data.cups[last]) return;
  data.cups[last] = true; dirty = true;
  const top = stats.weekTop(last, 3);
  top.forEach((r, i) => {
    if (!r.points) return;
    const place = i + 1, p = player(r.uid, r.name, r.avatar);
    p.cups[place] = (p.cups[place] || 0) + 1;
    p.trophies.unshift({ week: last, place, points: r.points }); p.trophies = p.trophies.slice(0, 20);
    give(p, CUP_REWARD[place]);
    pushNews(r.uid, { kind: 'cup', place, week: last, shells: CUP_REWARD[place] });
  });
}

// results: same list the games give the leaderboard: [{ uid, name, avatar, place, won?, bot? }]
function record(game, results) {
  if (!loaded) return;
  settleCups();
  const humans = (results || []).filter((r) => r && !r.bot && r.uid);
  if (!humans.length) return;
  const d = dayKey(), wk = stats ? stats.weekKey() : '';
  for (const r of humans) {
    const p = player(r.uid, r.name, r.avatar), st = today(p, d);
    const won = r.won != null ? !!r.won : r.place === 1;
    const ctx = { game, won, place: r.place, humans: humans.length };
    const before = levelOf(p.xp).level;
    const lines = [];
    let earned = 0;

    // streak (first match of the day)
    if (p.streak.last !== d) {
      const gap = p.streak.last ? dayDiff(p.streak.last, d) : null;
      let saved = false;
      if (gap === 1) p.streak.count += 1;
      else if (gap === 2 && p.streak.freezeWeek !== wk) { p.streak.count += 1; p.streak.freezeWeek = wk; saved = true; }
      else p.streak.count = 1;
      p.streak.last = d; p.streak.best = Math.max(p.streak.best, p.streak.count);
      const bonus = STREAK_SHELLS * Math.min(p.streak.count, STREAK_SHELLS_MAX_DAYS);
      earned += bonus;
      lines.push(saved ? `🛟 Streak saved by your weekly skip day — ${p.streak.count} days!` : `🔥 ${p.streak.count}-day streak +${bonus}`);
    }

    // match shells
    const social = humans.length >= 2;
    if (social || st.soloPaid < SOLO_PAID_PER_DAY) {
      if (!social) st.soloPaid += 1;
      let m = SHELLS.play + (won ? SHELLS.win : r.place === 2 ? SHELLS.second : r.place === 3 ? SHELLS.third : 0);
      if (social) m += SHELLS.friends;
      if (humans.length >= 4) m += SHELLS.crowd;
      earned += m;
    }

    // missions
    for (const ms of missionsFor(d)) {
      if (st.done.includes(ms.id)) continue;
      const add = ms.count(ctx, st);
      if (!add) continue;
      st.progress[ms.id] = Math.min(ms.target, (st.progress[ms.id] || 0) + add);
      if (st.progress[ms.id] >= ms.target) { st.done.push(ms.id); earned += MISSION_REWARD; lines.push(`🎯 Mission done: ${ms.text} +${MISSION_REWARD}`); }
    }
    if (!st.games.includes(game)) st.games.push(game);
    if (!st.bonus && st.done.length >= 3) { st.bonus = true; earned += ALL_MISSIONS_BONUS; lines.push(`🌊 All of today's tides cleared! +${ALL_MISSIONS_BONUS}`); }

    give(p, earned);
    const after = levelOf(p.xp);
    pushNews(r.uid, { kind: 'match', shells: earned, lines, levelUp: after.level > before ? after.level : null, title: after.title });
  }
  dirty = true;
  for (const fn of listeners) try { fn(); } catch {}
}

function view(uid) {
  settleCups();
  const d = dayKey(), p = data.players[uid];
  const st = p && p.today && p.today.day === d ? p.today : { progress: {}, done: [], bonus: false };
  const lv = levelOf(p ? p.xp : 0);
  // a streak is still alive today if they played yesterday (or the day before with the skip day unused)
  let streak = 0;
  if (p && p.streak.last) {
    const gap = dayDiff(p.streak.last, d);
    const freeOk = stats && p.streak.freezeWeek !== stats.weekKey();
    if (gap <= 1 || (gap === 2 && freeOk)) streak = p.streak.count;
  }
  return {
    uid, storage, xp: p ? p.xp : 0, shells: p ? p.shells : 0, ...lv,
    streak, bestStreak: p ? p.streak.best : 0, playedToday: !!(p && p.streak.last === d),
    skipDayFree: !p || !stats || p.streak.freezeWeek !== stats.weekKey(),
    missions: missionsFor(d).map((m) => ({ id: m.id, text: m.text, target: m.target, game: m.game || null, progress: st.progress[m.id] || 0, done: st.done.includes(m.id), reward: MISSION_REWARD })),
    allBonus: { reward: ALL_MISSIONS_BONUS, claimed: !!st.bonus },
    resetsIn: msToNextDay(),
    cups: p ? p.cups : { 1: 0, 2: 0, 3: 0 }, trophies: p ? p.trophies.slice(0, 5) : [],
  };
}

function cup() {
  settleCups();
  const last = stats.weekKey(new Date(Date.now() - 7 * 86400000));
  // the week ends Monday 00:00 server time (ISO weeks)
  const now = new Date(), end = new Date(now); end.setHours(24, 0, 0, 0);
  while (end.getDay() !== 1) end.setDate(end.getDate() + 1);
  return { week: stats.weekKey(), endsIn: end - now, rewards: CUP_REWARD, lastWeek: last, champions: stats.weekTop(last, 3), leaders: stats.weekTop(stats.weekKey(), 3) };
}

function newsFor(uid, since) { return (news.get(uid) || []).filter((n) => n.id > since); }
const latestNewsId = () => newsId;
function levels(uids) { const out = {}; for (const u of uids) { const p = data.players[u]; if (p) out[u] = levelOf(p.xp).level; } return out; }
function onChange(fn) { listeners.add(fn); }

module.exports = { init, record, view, cup, newsFor, latestNewsId, levels, levelOf, onChange, flush: save, storage, dayKey };
