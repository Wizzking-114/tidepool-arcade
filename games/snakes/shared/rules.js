// Snakes & Ladders rules, shared by server and browser.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnakesRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const GOAL = 100;
  const MAX_SEATS = 6;
  const TURN_SECONDS = 15;
  const MAX_BONUS_ROLLS = 2; // a 6 rolls again, at most twice in a row
  const STEP_MS = 190, JUMP_MS = 900; // client animation timing (server waits for it)

  // row 0 is the bottom row; rows snake left→right, right→left
  function cellRC(n) {
    const i = n - 1, row = Math.floor(i / 10), col = row % 2 === 0 ? i % 10 : 9 - (i % 10);
    return { row, col };
  }

  function genBoard(rng = Math.random) {
    const used = new Set([1, GOAL]);
    const pick = (lo, hi) => { for (let t = 0; t < 500; t++) { const n = lo + Math.floor(rng() * (hi - lo + 1)); if (!used.has(n)) { used.add(n); return n; } } return null; };
    const rowOf = (n) => Math.floor((n - 1) / 10);
    const ladders = {}, snakes = {};
    for (let k = 0; k < 7; k++) { // ladders: climb 1-4 rows
      const a = pick(2, 80); if (a == null) continue;
      let b = null;
      for (let t = 0; t < 60 && b == null; t++) { const c = pick(Math.min(99, a + 10), Math.min(99, a + 35)); if (c != null && rowOf(c) > rowOf(a)) b = c; else if (c != null) used.delete(c); }
      if (b == null) { used.delete(a); continue; }
      ladders[a] = b;
    }
    for (let k = 0; k < 7; k++) { // snakes: fall 1-5 rows; one big one near the top
      const h = k === 0 ? pick(91, 99) : pick(20, 98); if (h == null) continue;
      let tl = null;
      for (let t = 0; t < 60 && tl == null; t++) { const c = pick(Math.max(2, h - 50), Math.max(2, h - 10)); if (c != null && rowOf(c) < rowOf(h)) tl = c; else if (c != null) used.delete(c); }
      if (tl == null) { used.delete(h); continue; }
      snakes[h] = tl;
    }
    return { ladders, snakes };
  }

  // walk `roll` steps from pos; overshooting 100 bounces back
  function walk(pos, roll) {
    const path = [];
    let p = pos, dir = 1;
    for (let i = 0; i < roll; i++) { if (p + dir > GOAL) dir = -1; p += dir; path.push(p); }
    return path;
  }

  function resolve(board, pos, roll) {
    const path = walk(pos, roll);
    let to = path[path.length - 1], jump = null;
    if (board.ladders[to]) { jump = { kind: 'ladder', from: to, to: board.ladders[to] }; to = jump.to; }
    else if (board.snakes[to]) { jump = { kind: 'snake', from: to, to: board.snakes[to] }; to = jump.to; }
    return { path, jump, to };
  }
  const animMs = (mv) => mv.path.length * STEP_MS + (mv.jump ? JUMP_MS : 0) + 250;

  return { GOAL, MAX_SEATS, TURN_SECONDS, MAX_BONUS_ROLLS, STEP_MS, JUMP_MS, cellRC, genBoard, walk, resolve, animMs };
});
