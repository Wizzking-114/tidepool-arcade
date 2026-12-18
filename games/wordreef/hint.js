// Wordreef hint solver: finds the highest-scoring legal move for a rack.
'use strict';
const Rules = require('./shared/rules');

const indexes = new WeakMap(); // dict -> { byLen, byPos }
// Builds the index in small steps so a busy server can pause between them.
function* buildIndex(dict) {
  if (indexes.has(dict)) return;
  const byLen = [], byPos = new Map();
  let n = 0;
  for (const w of dict) {
    const L = w.length;
    (byLen[L] = byLen[L] || []).push(w);
    for (let i = 0; i < L; i++) {
      const k = L * 1000 + i * 32 + (w.charCodeAt(i) - 65);
      let a = byPos.get(k); if (!a) byPos.set(k, (a = [])); a.push(w);
    }
    if (++n % 200 === 0) yield;
  }
  indexes.set(dict, { byLen, byPos });
}
function getIndex(dict) {
  if (!indexes.has(dict)) for (const _ of buildIndex(dict));
  return indexes.get(dict);
}

function findBestMove(board, rack, opts, dict) {
  if (!rack.length) return null;
  const { byLen, byPos } = getIndex(dict);
  const N = Rules.SIZE;
  const blocked = new Set((opts.blocked || []).map((b) => b.r + ',' + b.c));
  const empty = board.every((row) => row.every((x) => !x));
  const tileAt = (r, c) => (r >= 0 && c >= 0 && r < N && c < N ? board[r][c] : null);
  const isAnchor = (r, c) => empty
    ? r === Rules.CENTER && c === Rules.CENTER
    : !board[r][c] && (tileAt(r - 1, c) || tileAt(r + 1, c) || tileAt(r, c - 1) || tileAt(r, c + 1));

  const counts = new Array(26).fill(0); let blanks = 0;
  for (const t of rack) { if (t.blank) blanks++; else counts[t.letter.charCodeAt(0) - 65]++; }

  // cross-check masks: which letters may sit on an empty square given the perpendicular word
  const ALL = (1 << 26) - 1;
  function crossMask(r, c, dir) {
    const [dr, dc] = dir === 'h' ? [1, 0] : [0, 1];
    let pre = '', suf = '';
    for (let rr = r - dr, cc = c - dc; tileAt(rr, cc); rr -= dr, cc -= dc) pre = tileAt(rr, cc).letter + pre;
    for (let rr = r + dr, cc = c + dc; tileAt(rr, cc); rr += dr, cc += dc) suf += tileAt(rr, cc).letter;
    if (!pre && !suf) return ALL;
    let m = 0;
    for (let k = 0; k < 26; k++) if (dict.has(pre + String.fromCharCode(65 + k) + suf)) m |= 1 << k;
    return m;
  }
  const masks = { h: [], v: [] };
  for (const d of ['h', 'v']) for (let r = 0; r < N; r++) { masks[d][r] = []; for (let c = 0; c < N; c++) masks[d][r][c] = board[r][c] ? 0 : crossMask(r, c, d); }

  // words made only from rack shells (for segments with no board letters)
  const formable = [];
  const tmp = new Array(26);
  for (let L = 2; L <= Math.min(rack.length, N); L++) {
    formable[L] = (byLen[L] || []).filter((w) => {
      tmp.fill(0); let wild = 0;
      for (let i = 0; i < L; i++) { const k = w.charCodeAt(i) - 65; if (++tmp[k] > counts[k] && ++wild > blanks) return false; }
      return true;
    });
  }

  let best = null;
  const need = new Array(26);
  for (const dir of ['h', 'v']) {
    const mk = masks[dir];
    for (let line = 0; line < N; line++) {
      const cell = (i) => (dir === 'h' ? [line, i] : [i, line]);
      for (let s = 0; s < N; s++) {
        const [pr, pc] = cell(s - 1);
        if (tileAt(pr, pc)) continue; // segment must start at a word boundary
        let empties = 0, anchor = false, bad = false;
        const fixed = [];
        for (let e = s; e < N; e++) {
          const [r, c] = cell(e);
          const t = board[r][c];
          if (t) fixed.push([e - s, t.letter]);
          else {
            if (blocked.has(r + ',' + c)) { bad = true; break; }
            empties++;
            if (isAnchor(r, c)) anchor = true;
          }
          if (empties > rack.length) break;
          const L = e - s + 1;
          if (L < 2 || !empties || !anchor) continue;
          const [nr, nc] = cell(e + 1);
          if (tileAt(nr, nc)) continue; // must end at a word boundary
          let list = (fixed.length ? byLen[L] : formable[L]) || [];
          for (const [i, ch] of fixed) { const a = byPos.get(L * 1000 + i * 32 + (ch.charCodeAt(0) - 65)) || []; if (a.length < list.length) list = a; }
          if (!list.length) continue;
          const eIdx = [], eMask = [];
          for (let i = 0; i < L; i++) { const [r2, c2] = cell(s + i); if (!board[r2][c2]) { eIdx.push(i); eMask.push(mk[r2][c2]); } }
          for (const w of list) {
            let ok = true;
            for (let f = 0; f < fixed.length; f++) if (w[fixed[f][0]] !== fixed[f][1]) { ok = false; break; }
            if (!ok) continue;
            for (let j = 0; j < eIdx.length; j++) if (!((eMask[j] >> (w.charCodeAt(eIdx[j]) - 65)) & 1)) { ok = false; break; }
            if (!ok) continue;
            // rack coverage for the empty squares
            need.fill(0); let wild = 0;
            for (let j = 0; j < eIdx.length; j++) { const k = w.charCodeAt(eIdx[j]) - 65; if (++need[k] > counts[k] && ++wild > blanks) break; }
            if (wild > blanks) continue;
            // assign real tiles first, blanks for the rest
            const used = new Set(), placements = [];
            for (let i = 0; i < L; i++) {
              const [r2, c2] = cell(s + i);
              if (board[r2][c2]) continue;
              const letter = w[i];
              let t = rack.find((x) => !x.blank && x.letter === letter && !used.has(x.id)) || rack.find((x) => x.blank && !used.has(x.id));
              used.add(t.id);
              placements.push({ r: r2, c: c2, letter, value: t.blank ? 0 : t.value, blank: !!t.blank, id: t.id });
            }
            const res = Rules.analyzeMove(board, placements, opts);
            if (res.error || !res.words.every((x) => dict.has(x.word))) continue;
            if (!best || res.total > best.total) {
              best = { total: res.total, words: res.words.map((x) => x.word), placements: placements.map((p) => ({ tileId: p.id, r: p.r, c: p.c, letter: p.letter })) };
            }
          }
        }
        if (bad) continue;
      }
    }
  }
  return best;
}

module.exports = { findBestMove, getIndex, buildIndex };
