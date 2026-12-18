// Saved data for the leaderboard, accounts and progress. Each store is one JSON document.
// Upstash Redis (REST) when UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set, otherwise a file in data/.
//
// Safety rule: nothing may be written until the saved copy has been read successfully. Otherwise a short database
// hiccup at startup would look like "no data yet", and the next save would wipe every account and score.
'use strict';
const fs = require('fs');
const path = require('path');

const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, ''); // forgive quotes pasted into Render
const UP_URL = clean(process.env.UPSTASH_REDIS_REST_URL).replace(/\/+$/, '');
const UP_TOKEN = clean(process.env.UPSTASH_REDIS_REST_TOKEN);
const storage = UP_URL && UP_TOKEN ? 'upstash' : 'file';
const DATA_DIR = process.env.ARCADE_DATA_DIR || path.join(__dirname, '..', 'data');
const TIMEOUT_MS = 5000, RETRY_MAX_MS = 15000;

const hideSecrets = (m) => [UP_URL, UP_TOKEN].filter(Boolean).reduce((t, v) => t.split(v).join('<hidden>'), String(m));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Error messages must never include the URL or token: they end up in the server log.
const urlLooksRight = /^https?:\/\/[^\s/]+$/.test(UP_URL);
async function redis(command, key, body) {
  if (!urlLooksRight) throw new Error('UPSTASH_REDIS_REST_URL is not a web address (it should start with https://). Was the token pasted there?');
  const r = await fetch(`${UP_URL}/${command}/${encodeURIComponent(key)}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${UP_TOKEN}` },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || !('result' in j)) throw new Error(`database answered ${r.status}${j.error ? ': ' + j.error : ''}`);
  return j.result;
}

function makeStore({ label, key, filename }) {
  const file = path.join(DATA_DIR, filename);
  let loaded = false;
  let chain = Promise.resolve(); // writes run one at a time, in order

  async function read() {
    if (storage === 'upstash') {
      const raw = await redis('get', key);
      return raw == null ? null : JSON.parse(raw);
    }
    if (!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
      const aside = `${file}.unreadable-${Date.now()}`;
      fs.copyFileSync(file, aside);
      console.warn(`${label}: file was unreadable, kept a copy at ${aside}`);
      return null;
    }
  }

  // Keeps trying until the saved copy is read. Resolves with the saved document, or null if there is none yet.
  async function load() {
    for (let wait = 500; ; wait = Math.min(wait * 2, RETRY_MAX_MS)) {
      try { const doc = await read(); loaded = true; return doc; } catch (e) {
        console.warn(`${label} load failed, retrying (nothing will be saved until it works):`, hideSecrets(e.message));
        await sleep(wait);
      }
    }
  }

  function write(body) {
    if (!loaded) return Promise.reject(new Error('not loaded yet'));
    const run = chain.then(async () => {
      if (storage === 'upstash') return void (await redis('set', key, body));
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(file + '.tmp', body); fs.renameSync(file + '.tmp', file);
    });
    chain = run.catch(() => {});
    return run;
  }

  return { load, write, idle: () => chain, isLoaded: () => loaded };
}

module.exports = { makeStore, storage };
