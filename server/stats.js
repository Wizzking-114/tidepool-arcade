// Arcade leaderboard: games report finished matches here; points are kept all-time and per week.
// Storage: see store.js (Upstash when configured, otherwise data/stats.json).
'use strict';
const { makeStore, storage } = require('./store');

const PLACE_POINTS = { 1: 10, 2: 5, 3: 3 };
const PLAY_POINTS = 1;
const store = makeStore({ label: 'Leaderboard', key: 'tidepool:stats:v1', filename: 'stats.json' });

let data = { all: {}, weeks: {}, recent: [] };
let dirty = false, loaded = false;

function weekKey(d = new Date()) {
  // ISO week, e.g. 2026-W49 (weeks start on Monday)
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y0) / 86400000 + 1) / 7)).padStart(2, '0')}`;
}

async function load() {
  data = (await store.load()) || data;
  data.all = data.all || {}; data.weeks = data.weeks || {}; data.recent = data.recent || [];
  loaded = true;
  console.log(`Leaderboard: ${Object.keys(data.all).length} players loaded (storage: ${storage})`);
}
async function save() {
  if (!loaded || !dirty) return store.idle();
  dirty = false;
  // keep the last 12 weeks
  const keys = Object.keys(data.weeks).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 12))) delete data.weeks[k];
  const body = JSON.stringify(data);
  try { await store.write(body); } catch (e) { dirty = true; console.warn('Leaderboard save failed:', e.message); }
}
setInterval(save, 5000).unref();
const ready = load();

function bump(table, p, game, pts, won) {
  const e = table[p.uid] || (table[p.uid] = { name: p.name, avatar: p.avatar, points: 0, wins: 0, played: 0, games: {} });
  e.name = p.name; e.avatar = p.avatar; e.last = Date.now();
  e.points += pts; e.played += 1; if (won) e.wins += 1;
  const g = e.games[game] || (e.games[game] = { points: 0, wins: 0, played: 0, best: 0 });
  g.points += pts; g.played += 1; if (won) g.wins += 1;
  if (Number.isFinite(p.score)) g.best = Math.max(g.best, p.score);
}

// results: [{ uid, name, avatar, place (1 = best), won?, score?, bot? }]
// Only games with 2+ real people count, so nobody can farm points against bots.
function report(game, results, label) {
  const humans = (results || []).filter((p) => p && !p.bot && p.uid);
  if (!loaded || humans.length < 2) return null;
  const week = weekKey();
  data.weeks[week] = data.weeks[week] || {};
  const awarded = [];
  for (const p of humans) {
    const won = p.won != null ? !!p.won : p.place === 1;
    const pts = PLAY_POINTS + (won && p.place == null ? PLACE_POINTS[1] : PLACE_POINTS[p.place] || 0);
    bump(data.all, p, game, pts, won);
    bump(data.weeks[week], p, game, pts, won);
    awarded.push({ name: p.name, avatar: p.avatar, uid: p.uid, pts, won, place: p.place });
  }
  awarded.sort((a, b) => b.pts - a.pts);
  data.recent.unshift({ t: Date.now(), game, label: label || '', players: awarded.slice(0, 8) });
  data.recent = data.recent.slice(0, 30);
  dirty = true;
  for (const fn of listeners) try { fn(); } catch {}
  return awarded;
}

const listeners = new Set();
function onChange(fn) { listeners.add(fn); }

function board({ period = 'week', game = 'all', limit = 25 } = {}) {
  const table = period === 'all' ? data.all : data.weeks[weekKey()] || {};
  const rows = Object.entries(table).map(([uid, e]) => {
    const g = game === 'all' ? e : e.games[game];
    if (!g || !g.played) return null;
    return { uid, name: e.name, avatar: e.avatar, points: g.points, wins: g.wins, played: g.played, best: g.best || 0 };
  }).filter(Boolean);
  rows.sort((a, b) => b.points - a.points || b.wins - a.wins || a.played - b.played);
  rows.forEach((r, i) => (r.rank = i + 1));
  return { period, game, week: weekKey(), storage, loaded, rows: rows.slice(0, limit), total: rows.length, recent: data.recent.slice(0, 12) };
}

// top players of a given week (for the Reef Cup)
function weekTop(week, n = 3) {
  const table = data.weeks[week] || {};
  return Object.entries(table).map(([uid, e]) => ({ uid, name: e.name, avatar: e.avatar, points: e.points, wins: e.wins, played: e.played }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.played - b.played).slice(0, n);
}

// a player's own rank even if they're outside the top list
function rankOf(uid, opts) {
  const all = board({ ...opts, limit: 100000 });
  return all.rows.find((r) => r.uid === uid) || null;
}

module.exports = { ready, weekTop, isLoaded: () => loaded, report, board, rankOf, onChange, weekKey, flush: save, storage, PLACE_POINTS };
