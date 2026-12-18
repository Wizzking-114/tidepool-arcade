// The Wordreef word list and its hint index. Loading them takes seconds on a small server, and Node does nothing
// else meanwhile, so it happens in short slices in the background, after the arcade has opened.
'use strict';
const fs = require('fs');
const Rules = require('./shared/rules');
const { buildIndex } = require('./hint');

const SLICE_MS = 12, GAP_MS = 8;
const words = new Set();
let job = null, done = false, timer = null;

function* build() {
  let n = 0;
  for (const w of fs.readFileSync(require('word-list'), 'utf8').split('\n')) {
    const t = w.trim().toUpperCase();
    if (t.length >= 2 && t.length <= Rules.SIZE && /^[A-Z]+$/.test(t)) words.add(t);
    if (++n % 200 === 0) yield;
  }
  yield* buildIndex(words);
}
function step(untilMs) {
  job = job || build();
  while (!done && Date.now() < untilMs) {
    if (job.next().done) { done = true; job = null; console.log(`Dictionary: ${words.size} words`); }
  }
}
function tick() {
  step(Date.now() + SLICE_MS);
  if (!done) (timer = setTimeout(tick, GAP_MS)).unref();
}

// start loading after `delay` ms; a later call with a shorter delay brings it forward
let running = false;
function preload(delay = 0) {
  if (done || running) return;
  clearTimeout(timer);
  (timer = setTimeout(() => { running = true; tick(); }, delay)).unref();
}
// the complete dictionary; finishes loading on the spot if someone needs it before the background work is done
function get() {
  if (!done) { clearTimeout(timer); running = true; step(Infinity); }
  return words;
}

module.exports = { preload, get, isReady: () => done };
