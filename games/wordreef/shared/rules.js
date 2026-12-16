// Wordreef rules — shared by the server (validation) and the client (live score preview).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Rules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SIZE = 15;
  const CENTER = 7;
  const RACK_SIZE = 7;
  const MIN_PLAYERS = 2;
  const MAX_PLAYERS = 8;
  const TURN_SECONDS = 60;

  // letter: [points, count in one set]
  const LETTERS = {
    A: [1, 9], B: [3, 2], C: [3, 2], D: [2, 4], E: [1, 12], F: [4, 2], G: [3, 3],
    H: [4, 2], I: [1, 9], J: [9, 1], K: [5, 1], L: [1, 4], M: [3, 2], N: [1, 6],
    O: [1, 8], P: [3, 2], Q: [10, 1], R: [1, 6], S: [1, 4], T: [1, 6], U: [2, 4],
    V: [5, 2], W: [4, 2], X: [8, 1], Y: [4, 2], Z: [10, 1],
  };
  const WILDS = 2;

  // Wordreef twists
  const FULL_REEF_BONUS = 40;   // use all 7 shells in one turn
  const DEEP_DIVE_LEN = 6;      // any word of 6+ letters…
  const DEEP_DIVE_BONUS = 8;    // …earns this
  const CURRENT_STEP = 3;       // riding the current: +3 per consecutive scoring turn
  const CURRENT_MAX = 12;
  const DOUBLE_CATCH_BONUS = 5;   // 2 words in one move
  const TRIPLE_CATCH_BONUS = 15;  // 3+ words in one move
  const MEGA_REEF_BONUS = 20;     // 3+ new shells on bonus squares
  const SHARK_PENALTY = 5;        // per shell dropped in Shark Waters
  const CHAMPION_BONUS = 10;      // longest word of the round
  const EVENT_EVERY = 3;          // a reef event starts every 3rd round
  const EVENTS = {
    sharks: { name: 'Shark Waters', icon: '🦈', desc: 'Sharks circle 4 squares this round — each shell dropped there costs −5!' },
    jelly: { name: 'Jellyfish Bloom', icon: '🪼', desc: '4 glowing jellyfish squares double your word this round.' },
    treasure: { name: 'Treasure Rush', icon: '💎', desc: '3 extra treasure chests wash up on the reef!' },
    tsunami: { name: 'Tsunami', icon: '🌊', desc: 'A giant wave scatters the bonus squares to new spots!' },
    turtle: { name: 'Ancient Turtle', icon: '🐢', desc: 'The ancient turtle gifts every diver a power-up.' },
  };
  const CHEST_TIERS = {
    bronze: { name: 'Bronze', color: '#cd8a4f' },
    silver: { name: 'Silver', color: '#cfd8e3' },
    gold: { name: 'Gold', color: '#ffd166' },
    legendary: { name: 'Legendary', color: '#c99bff' },
  };
  // ---------- Boss Raid (co-op) ----------
  const MAX_ROUNDS = 10;           // versus games end after this many rounds
  const HINTS = 3;                 // hints per player per game
  const BOSS_ROUNDS = 10;          // beat the boss within this many rounds
  const LENGTH_DAMAGE = 3;         // extra damage per letter beyond 4 in your longest word
  const BOSS_SHARK_DAMAGE = 15;    // Shark Bite used on the boss
  const BOSSES = {
    puffer: { name: 'Puffer King', icon: '🐡', level: 1, hpBase: 80, hpPer: 50, every: 2, strikes: 1, attacks: ['slam', 'whirl', 'heal'], blurb: 'Grumpy, spiky, and full of hot air.' },
    kraken: { name: 'The Kraken', icon: '🦑', level: 2, hpBase: 160, hpPer: 85, every: 1, strikes: 1, attacks: ['slam', 'whirl', 'sharks', 'heal'], blurb: 'Eight arms. Zero patience.' },
    leviathan: { name: 'Leviathan', icon: '🐉', level: 3, hpBase: 240, hpPer: 115, every: 1, strikes: 2, attacks: ['slam', 'whirl', 'sharks', 'heal'], unlock: 'kraken', blurb: 'The deep itself, awake and hungry.' },
  };
  const BOSS_ATTACKS = {
    slam: { name: 'Tentacle Slam', icon: '💥', desc: 'Smashes ink onto 3 squares until next round.' },
    whirl: { name: 'Whirlpool', icon: '🌀', desc: 'Drags a shell from a diver back into the sea.' },
    sharks: { name: 'Shark Swarm', icon: '🦈', desc: 'Sharks guard 4 squares this round (−5 per shell).' },
    heal: { name: 'Regenerate', icon: '💚', desc: 'Heals 8% of its health.' },
  };
  const BOSS_POWER_DESC = {
    shark: 'Bite the boss for 15 damage.',
    ink: 'Blind the boss: it skips its next attack.',
    shield: 'Blocks the next boss attack for the whole team — works automatically.',
  };
  function bossMaxHp(kind, players) { const b = BOSSES[kind]; return b.hpBase + b.hpPer * players; }
  function lengthDamage(words) {
    const longest = Math.max(0, ...words.map((w) => (w.word || w).length));
    return Math.max(0, longest - 4) * LENGTH_DAMAGE;
  }
  const TIDE_POOL = 'BCDFGHKLMNPRTVWY'.split(''); // tide letter scores double this round

  const PREMIUM_INFO = {
    P: { name: 'Pearl', short: '2L', letter: 2, word: 1 },
    C: { name: 'Coral', short: '3L', letter: 3, word: 1 },
    W: { name: 'Wave', short: '2W', letter: 1, word: 2 },
    K: { name: 'Kraken', short: '3W', letter: 1, word: 3 },
    S: { name: 'Heart', short: '★', letter: 1, word: 2 },
  };

  // One-eighth of the board; mirrored 8 ways to make Wordreef's own ring layout.
  const OCTANT = {
    K: [[0, 7], [2, 2]],
    W: [[1, 5], [4, 4], [3, 7]],
    C: [[0, 3], [5, 5], [2, 6]],
    P: [[1, 2], [3, 3], [6, 7], [6, 4]],
  };

  function buildPremiums() {
    const m = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    const L = SIZE - 1;
    for (const type in OCTANT) {
      for (const [r, c] of OCTANT[type]) {
        for (const [a, b] of [[r, c], [c, r]]) {
          for (const [x, y] of [[a, b], [a, L - b], [L - a, b], [L - a, L - b]]) m[x][y] = type;
        }
      }
    }
    m[CENTER][CENTER] = 'S';
    return m;
  }
  const PREMIUMS = buildPremiums();

  function shuffle(a, rng = Math.random) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function makeBag(numPlayers, rng = Math.random) {
    const mult = numPlayers > 4 ? 1.5 : 1;
    const bag = [];
    let id = 0;
    for (const l in LETTERS) {
      const n = Math.round(LETTERS[l][1] * mult);
      for (let i = 0; i < n; i++) bag.push({ id: 't' + id++, letter: l, value: LETTERS[l][0], blank: false });
    }
    for (let i = 0; i < Math.round(WILDS * mult); i++) bag.push({ id: 't' + id++, letter: '', value: 0, blank: true });
    return shuffle(bag, rng);
  }

  function emptyBoard() {
    return Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
  }

  // board[r][c] = null | {letter, value, blank}
  // placements = [{r, c, letter, value, blank}]
  function analyzeMove(board, placements, opts = {}) {
    const tide = opts.tide || null;
    if (!placements.length) return { error: 'Place at least one shell.' };
    const placed = new Map();
    for (const p of placements) {
      if (!(p.r >= 0 && p.r < SIZE && p.c >= 0 && p.c < SIZE)) return { error: 'That shell is off the reef.' };
      if (board[p.r][p.c]) return { error: 'That square is already taken.' };
      const k = p.r + ',' + p.c;
      if (placed.has(k)) return { error: 'Two shells on one square.' };
      if (!/^[A-Z]$/.test(p.letter || '')) return { error: 'Pick a letter for your wild shell.' };
      if ((opts.blocked || []).some((b) => b.r === p.r && b.c === p.c)) return { error: 'That square is covered in ink! 🐙' };
      placed.set(k, p);
    }
    const at = (r, c) => {
      if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) return null;
      return board[r][c] || placed.get(r + ',' + c) || null;
    };

    const rows = new Set(placements.map((p) => p.r));
    const cols = new Set(placements.map((p) => p.c));
    let dir;
    if (placements.length === 1) {
      const { r, c } = placements[0];
      dir = at(r, c - 1) || at(r, c + 1) ? 'h' : 'v';
    } else if (rows.size === 1) dir = 'h';
    else if (cols.size === 1) dir = 'v';
    else return { error: 'Shells must sit in one straight line.' };
    const dr = dir === 'v' ? 1 : 0;
    const dc = dir === 'h' ? 1 : 0;

    const sorted = placements.slice().sort((a, b) => (dir === 'h' ? a.c - b.c : a.r - b.r));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    for (let r = first.r, c = first.c; r <= last.r && c <= last.c; r += dr, c += dc) {
      if (!at(r, c)) return { error: 'Shells must form one unbroken line.' };
    }

    const boardEmpty = board.every((row) => row.every((x) => !x));
    if (boardEmpty) {
      if (!placed.has(CENTER + ',' + CENTER)) return { error: 'The first word must cover the Heart ★ in the middle.' };
      if (placements.length < 2) return { error: 'The first word needs at least 2 letters.' };
    } else {
      const touches = placements.some((p) =>
        [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => {
          const r = p.r + a, c = p.c + b;
          return r >= 0 && c >= 0 && r < SIZE && c < SIZE && board[r][c];
        })
      );
      if (!touches) return { error: 'New shells must connect to the reef.' };
    }

    const readWord = (r, c, wr, wc) => {
      while (at(r - wr, c - wc)) { r -= wr; c -= wc; }
      const cells = [];
      while (at(r, c)) {
        cells.push({ r, c, tile: at(r, c), isNew: placed.has(r + ',' + c) });
        r += wr; c += wc;
      }
      return cells;
    };

    const words = [];
    const main = readWord(first.r, first.c, dr, dc);
    if (main.length >= 2) words.push(main);
    for (const p of placements) {
      const cross = readWord(p.r, p.c, dc, dr);
      if (cross.length >= 2) words.push(cross);
    }
    if (!words.length) return { error: 'Make a word of at least 2 letters.' };

    const prem = opts.premiums || PREMIUMS;
    const jelly = new Set((opts.jelly || []).map((q) => q.r + ',' + q.c));
    const sharks = new Set((opts.sharks || []).map((q) => q.r + ',' + q.c));
    let total = 0;
    const out = [];
    for (const cells of words) {
      let sum = 0, wm = 1;
      for (const cell of cells) {
        let v = cell.tile.blank ? 0 : cell.tile.value;
        if (cell.isNew) {
          if (tide && !cell.tile.blank && cell.tile.letter === tide) v *= 2;
          const pr = prem[cell.r][cell.c];
          if (pr) { v *= PREMIUM_INFO[pr].letter; wm *= PREMIUM_INFO[pr].word; }
          if (jelly.has(cell.r + ',' + cell.c)) wm *= 2;
        }
        sum += v;
      }
      const score = sum * wm;
      total += score;
      out.push({ word: cells.map((x) => x.tile.letter).join(''), score, cells: cells.map((x) => ({ r: x.r, c: x.c })) });
    }

    if (opts.riptide) total *= 2;
    const chestsHit = (opts.chests || []).filter((ch) => placed.has(ch.r + ',' + ch.c));

    const bonuses = [];
    if (opts.riptide) bonuses.push({ name: 'Riptide ×2', points: 0 });
    if (placements.length === RACK_SIZE) bonuses.push({ name: 'Full Reef', points: FULL_REEF_BONUS });
    if (out.some((w) => w.word.length >= DEEP_DIVE_LEN)) bonuses.push({ name: 'Deep Dive', points: DEEP_DIVE_BONUS });
    // word combos
    if (out.length >= 3) bonuses.push({ name: 'Triple Catch', points: TRIPLE_CATCH_BONUS });
    else if (out.length === 2) bonuses.push({ name: 'Double Catch', points: DOUBLE_CATCH_BONUS });
    const premiumsHit = placements.filter((q) => prem[q.r][q.c] || jelly.has(q.r + ',' + q.c)).length;
    if (premiumsHit >= 3) bonuses.push({ name: 'Mega Reef', points: MEGA_REEF_BONUS });
    const bitten = placements.filter((q) => sharks.has(q.r + ',' + q.c)).length;
    if (bitten) bonuses.push({ name: `Shark Waters −${bitten * SHARK_PENALTY}`, points: -bitten * SHARK_PENALTY });
    for (const b of bonuses) total += b.points;
    return { words: out, total, bonuses, dir, chestsHit, premiumsHit };
  }

  // Treasure chests & power-ups
  const MAX_POWERS = 2;
  const MAX_CHESTS = 4;
  const POWERS = {
    riptide: { name: 'Riptide', icon: '🌊', desc: 'Your next word scores double.' },
    bubble: { name: 'Time Bubble', icon: '🫧', desc: '+30 seconds this turn.' },
    pearl: { name: 'Pearl Diver', icon: '✦', desc: 'Get a wild shell.' },
    shark: { name: 'Shark Bite', icon: '🦈', desc: 'Steal a random shell from a rival.', attack: true },
    ink: { name: 'Ink Cloud', icon: '🐙', desc: 'Blot out a square until your next turn.', attack: true },
    shield: { name: 'Coral Shield', icon: '🪸', desc: 'Blocks the next Shark Bite on you — works automatically.', passive: true },
  };
  const BUBBLE_SECONDS = 30;

  function currentBonus(streak) {
    // streak = number of consecutive scoring turns including this one
    return Math.min(CURRENT_MAX, Math.max(0, streak - 1) * CURRENT_STEP);
  }

  return {
    SIZE, CENTER, RACK_SIZE, MIN_PLAYERS, MAX_PLAYERS, TURN_SECONDS,
    LETTERS, PREMIUMS, PREMIUM_INFO, TIDE_POOL,
    FULL_REEF_BONUS, DEEP_DIVE_LEN, DEEP_DIVE_BONUS, CURRENT_STEP, CURRENT_MAX,
    MAX_POWERS, MAX_CHESTS, POWERS, BUBBLE_SECONDS,
    MAX_ROUNDS, HINTS, BOSS_ROUNDS, LENGTH_DAMAGE, BOSS_SHARK_DAMAGE, BOSSES, BOSS_ATTACKS, BOSS_POWER_DESC, bossMaxHp, lengthDamage,
    DOUBLE_CATCH_BONUS, TRIPLE_CATCH_BONUS, MEGA_REEF_BONUS, SHARK_PENALTY, CHAMPION_BONUS, EVENT_EVERY, EVENTS, CHEST_TIERS,
    shuffle, makeBag, emptyBoard, analyzeMove, currentBonus,
  };
});
