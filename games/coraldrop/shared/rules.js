// Coral Drop engine — pure game logic (no drawing), shared by the browser and tests.
// Pairs of sea gems fall into a 6x13 well. 4+ touching gems of one colour pop; pops can chain.
// Cells: 0 empty, 1-5 gems, 9 sand (junk from rivals — pops when a group next to it pops).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CoralDrop = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const W = 6, H = 13, SAND = 9, SPAWN_X = 2;
  const CHAIN_POWER = [0, 1, 4, 8, 16, 32, 64, 96, 128, 160];

  function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // satellite offsets for rotation 0..3 (up, right, down, left)
  const OFF = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  function create(seed) {
    const r = rng(seed);
    const g = { grid: new Array(W * H).fill(0), score: 0, colors: 4, rand: r, queue: [], piece: null, over: false, chainMax: 0, popped: 0, pieces: 0, incoming: 0 };
    for (let i = 0; i < 3; i++) g.queue.push(newPair(g));
    spawn(g);
    return g;
  }
  function newPair(g) { return [1 + Math.floor(g.rand() * g.colors), 1 + Math.floor(g.rand() * g.colors)]; }
  const at = (g, x, y) => (x < 0 || x >= W || y >= H ? -1 : y < 0 ? 0 : g.grid[y * W + x]);
  function cells(p) { const o = OFF[p.rot]; return [[p.x, p.y, p.a], [p.x + o[0], p.y + o[1], p.b]]; }
  function fits(g, p) { return cells(p).every(([x, y]) => at(g, x, y) === 0); }
  function spawn(g) {
    const [a, b] = g.queue.shift();
    g.queue.push(newPair(g));
    g.piece = { x: SPAWN_X, y: 1, rot: 0, a, b };
    g.pieces++;
    if (g.pieces % 40 === 0 && g.colors < 5) g.colors = 5; // a 5th colour later on
    if (!fits(g, g.piece) || at(g, SPAWN_X, 1) !== 0) { g.over = true; }
  }
  function move(g, dx) { const p = { ...g.piece, x: g.piece.x + dx }; if (fits(g, p)) { g.piece = p; return true; } return false; }
  function rotate(g, dir = 1) {
    const p = { ...g.piece, rot: (g.piece.rot + dir + 4) % 4 };
    if (fits(g, p)) { g.piece = p; return true; }
    for (const kick of [[-1, 0], [1, 0], [0, -1]]) { const q = { ...p, x: p.x + kick[0], y: p.y + kick[1] }; if (fits(g, q)) { g.piece = q; return true; } }
    // squeezed: flip the pair instead
    const f = { ...g.piece, a: g.piece.b, b: g.piece.a }; g.piece = f; return true;
  }
  // returns true if the piece moved, false if it landed (then call lock)
  function step(g) { const p = { ...g.piece, y: g.piece.y + 1 }; if (fits(g, p)) { g.piece = p; return true; } return false; }
  function hardDrop(g) { let n = 0; while (step(g)) n++; return n; }

  function lock(g) {
    for (const [x, y, c] of cells(g.piece)) if (y >= 0) g.grid[y * W + x] = c;
    g.piece = null;
  }
  // let single cells fall; returns list of moves for animation
  function settle(g) {
    let moved = false;
    for (let x = 0; x < W; x++) {
      let write = H - 1;
      for (let y = H - 1; y >= 0; y--) {
        const v = g.grid[y * W + x];
        if (v) { if (write !== y) { g.grid[write * W + x] = v; g.grid[y * W + x] = 0; moved = true; } write--; }
      }
    }
    return moved;
  }
  // find groups to pop; returns array of index arrays (gems) and the sand that breaks with them
  function findPops(g) {
    const seen = new Array(W * H).fill(false), groups = [];
    for (let i = 0; i < W * H; i++) {
      const c = g.grid[i];
      if (!c || c === SAND || seen[i]) continue;
      const stack = [i], grp = []; seen[i] = true;
      while (stack.length) {
        const j = stack.pop(); grp.push(j);
        const x = j % W, y = (j / W) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy; if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
          const k = ny * W + nx; if (!seen[k] && g.grid[k] === c) { seen[k] = true; stack.push(k); }
        }
      }
      if (grp.length >= 4) groups.push(grp);
    }
    const sand = new Set();
    for (const grp of groups) for (const j of grp) {
      const x = j % W, y = (j / W) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx >= 0 && nx < W && ny >= 0 && ny < H && g.grid[ny * W + nx] === SAND) sand.add(ny * W + nx); }
    }
    return { groups, sand: [...sand] };
  }
  // pop one chain link; returns { popped, score, groups, sand } or null if nothing popped
  function popOnce(g, chain) {
    const { groups, sand } = findPops(g);
    if (!groups.length) return null;
    const n = groups.reduce((a, gr) => a + gr.length, 0);
    const colorsUsed = new Set(groups.map((gr) => g.grid[gr[0]])).size;
    const groupBonus = groups.reduce((a, gr) => a + Math.max(0, gr.length - 4) * 2, 0);
    const mult = Math.max(1, (CHAIN_POWER[Math.min(chain, CHAIN_POWER.length - 1)] || 160) + groupBonus + (colorsUsed - 1) * 3);
    const score = n * 10 * mult;
    for (const gr of groups) for (const j of gr) g.grid[j] = 0;
    for (const j of sand) g.grid[j] = 0;
    g.score += score; g.popped += n; g.chainMax = Math.max(g.chainMax, chain);
    return { popped: n, score, groups, sand, chain };
  }
  // drop n sand blocks spread across columns; returns how many landed
  function addSand(g, n) {
    const cols = []; for (let i = 0; i < n; i++) cols.push(i % W);
    for (let i = cols.length - 1; i > 0; i--) { const j = Math.floor(g.rand() * (i + 1)); [cols[i], cols[j]] = [cols[j], cols[i]]; }
    let placed = 0;
    for (const x of cols) { if (g.grid[x] === 0) { g.grid[x] = SAND; placed++; settle(g); } }
    return placed;
  }
  const attackFor = (score) => Math.floor(score / 70);
  const serialize = (g) => g.grid.map((v) => (v === SAND ? 's' : v)).join('');

  return { W, H, SAND, SPAWN_X, OFF, create, spawn, move, rotate, step, hardDrop, lock, settle, popOnce, addSand, cells, fits, attackFor, serialize };
});
