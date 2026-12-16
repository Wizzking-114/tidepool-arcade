// Player accounts: username + password, so a player's name, avatar and leaderboard stats follow them to any device.
// Passwords are hashed with scrypt; logins get a random session token. Same storage as the leaderboard:
// Upstash when configured, otherwise data/accounts.json.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEY = 'tidepool:accounts:v1';
const FILE = path.join(__dirname, '..', 'data', 'accounts.json');
const UP_URL = process.env.UPSTASH_REDIS_REST_URL, UP_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const storage = UP_URL && UP_TOKEN ? 'upstash' : 'file';
const SESSION_DAYS = 180;

let data = { users: {}, sessions: {} }; // users: lowercased name -> {uid, name, avatar, salt, hash, created}; sessions: token -> {uid, exp}
let dirty = false, loaded = false;
const byUid = new Map();
const reindex = () => { byUid.clear(); for (const [k, u] of Object.entries(data.users)) byUid.set(u.uid, k); };

(async function load() {
  try {
    if (storage === 'upstash') {
      const r = await fetch(`${UP_URL}/get/${encodeURIComponent(KEY)}`, { headers: { Authorization: `Bearer ${UP_TOKEN}` } });
      const j = await r.json();
      if (j.result) data = JSON.parse(j.result);
    } else if (fs.existsSync(FILE)) data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) { console.warn('Accounts load failed:', e.message); }
  data.users = data.users || {}; data.sessions = data.sessions || {};
  reindex(); loaded = true;
  console.log(`Accounts: ${Object.keys(data.users).length} loaded (storage: ${storage})`);
})();

async function save() {
  if (!dirty) return;
  dirty = false;
  const now = Date.now();
  for (const [t, s] of Object.entries(data.sessions)) if (s.exp < now) delete data.sessions[t];
  const body = JSON.stringify(data);
  try {
    if (storage === 'upstash') await fetch(`${UP_URL}/set/${encodeURIComponent(KEY)}`, { method: 'POST', headers: { Authorization: `Bearer ${UP_TOKEN}` }, body });
    else { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE + '.tmp', body); fs.renameSync(FILE + '.tmp', FILE); }
  } catch (e) { dirty = true; console.warn('Accounts save failed:', e.message); }
}
setInterval(save, 3000).unref();

const hashPw = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k.toString('hex')))));
const pub = (u) => ({ uid: u.uid, name: u.name, avatar: u.avatar });
function newSession(uid) {
  const token = crypto.randomBytes(32).toString('hex');
  data.sessions[token] = { uid, exp: Date.now() + SESSION_DAYS * 86400000 };
  dirty = true;
  return token;
}

// simple brute-force guard: 10 attempts per minute per IP+name
const attempts = new Map();
function limited(key) {
  const now = Date.now(), a = (attempts.get(key) || []).filter((t) => now - t < 60000);
  a.push(now); attempts.set(key, a);
  return a.length > 10;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of attempts) if (!a.some((t) => now - t < 60000)) attempts.delete(k); }, 60000).unref();

function checkName(name) {
  const n = String(name || '').trim();
  if (n.length < 3 || n.length > 16) return 'Username must be 3–16 characters.';
  if (!/^[A-Za-z0-9_ ]+$/.test(n)) return 'Use letters, numbers, spaces or _ only.';
  return null;
}

async function register({ name, password, avatar }, ip, avatars) {
  if (!loaded) return { error: 'Server is still starting — try again in a moment.' };
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  const bad = checkName(n); if (bad) return { error: bad };
  if (typeof password !== 'string' || password.length < 6 || password.length > 100) return { error: 'Password must be at least 6 characters.' };
  if (limited('reg:' + ip)) return { error: 'Too many tries — wait a minute.' };
  const k = n.toLowerCase();
  if (data.users[k]) return { error: 'That username is taken.' };
  const salt = crypto.randomBytes(16).toString('hex');
  const u = { uid: 'acc' + crypto.randomBytes(8).toString('hex'), name: n, avatar: avatars.includes(avatar) ? avatar : avatars[0], salt, hash: await hashPw(password, salt), created: Date.now() };
  if (data.users[k]) return { error: 'That username is taken.' };
  data.users[k] = u; byUid.set(u.uid, k); dirty = true;
  return { token: newSession(u.uid), account: pub(u) };
}

async function login({ name, password }, ip) {
  if (!loaded) return { error: 'Server is still starting — try again in a moment.' };
  const k = String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (limited('login:' + ip + ':' + k)) return { error: 'Too many tries — wait a minute.' };
  const u = data.users[k];
  const hash = await hashPw(String(password || ''), u ? u.salt : 'nosalt-nosalt');
  if (!u || !crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(u.hash, 'hex'))) return { error: 'Wrong username or password.' };
  return { token: newSession(u.uid), account: pub(u) };
}

function verify(token) {
  if (typeof token !== 'string' || token.length !== 64) return null;
  const s = data.sessions[token];
  if (!s || s.exp < Date.now()) return null;
  const k = byUid.get(s.uid);
  return k ? pub(data.users[k]) : null;
}
function logout(token) { if (data.sessions[token]) { delete data.sessions[token]; dirty = true; } }
function setAvatar(token, avatar, avatars) {
  const a = verify(token); if (!a || !avatars.includes(avatar)) return null;
  data.users[byUid.get(a.uid)].avatar = avatar; dirty = true;
  return verify(token);
}

// for game servers: who is this connection? Accounts win; guests can't borrow an account's uid.
const cleanUid = (u) => (typeof u === 'string' && /^[a-z0-9]{6,40}$/i.test(u) ? u : null);
function identify(msg, fallback) {
  const acc = verify(msg && msg.token);
  if (acc) return { uid: acc.uid, name: acc.name, avatar: acc.avatar, account: true };
  const u = cleanUid(msg && msg.uid);
  return { uid: u && !u.startsWith('acc') ? u : fallback, name: null, avatar: null, account: false };
}

module.exports = { register, login, verify, logout, setAvatar, identify, storage, flush: save };
