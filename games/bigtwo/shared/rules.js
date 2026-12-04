// Big Two rules — shared by the server (validation, bots) and the client (preview, hints).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BigTwo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
  const SUITS = ['♦', '♣', '♥', '♠']; // lowest → highest
  const SUIT_NAMES = ['Diamonds', 'Clubs', 'Hearts', 'Spades'];
  const MAX_SEATS = 4;
  const HAND_SIZE = 13;
  const TURN_SECONDS = 30;
  const ROUND_OPTIONS = [3, 5, 10];
  const SPEED_SECONDS = 10;
  // a twist card is flipped at the start of every round
  const TWISTS = {
    classic: { name: 'Classic Round', icon: '🃏', desc: 'No twist — pure Big Two.' },
    revolution: { name: 'Revolution!', icon: '🔁', desc: 'Card order flips: 3 is HIGH, 2 is LOW. Suits stay the same.' },
    reverse: { name: 'Reverse', icon: '↩️', desc: 'Play goes the other way around the table.' },
    speed: { name: 'Speed Round', icon: '⚡', desc: 'Only 10 seconds per turn. Think fast!' },
    double: { name: 'Double Stakes', icon: '💰', desc: 'Penalties are doubled this round.' },
    lucky: { name: 'Lucky Suit', icon: '🍀', desc: 'Every card of the lucky suit you play is worth +1 point.' },
  };

  // card id 0..51: value order = rank * 4 + suit, so a bigger id always beats a smaller one as a single
  const rankOf = (c) => Math.floor(c / 4);
  const suitOf = (c) => c % 4;
  const label = (c) => RANKS[rankOf(c)] + SUITS[suitOf(c)];
  const isRed = (c) => suitOf(c) === 0 || suitOf(c) === 2;

  function deck() { return Array.from({ length: 52 }, (_, i) => i); }
  function shuffle(a, rng = Math.random) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  const FIVE = { straight: 1, flush: 2, fullhouse: 3, four: 4, straightflush: 5, royalflush: 6 };
  const NAMES = { single: 'Single', pair: 'Pair', triple: 'Triple', straight: 'Straight', flush: 'Flush', fullhouse: 'Full House', four: 'Four of a Kind', straightflush: 'Straight Flush', royalflush: 'Royal Flush' };

  // card value in the current order. Revolution flips ranks (3 high, 2 low); suits keep their order.
  const value = (c, rev) => (rev ? (12 - rankOf(c)) * 4 + suitOf(c) : c);
  const BOMBS = new Set(['four', 'straightflush', 'royalflush']);
  const isBomb = (p) => !!p && BOMBS.has(p.type);

  // -> { type, n, key, name, bomb } or null
  function classify(cards, rev) {
    const orig = cards.slice().sort((a, b) => value(a, rev) - value(b, rev));
    const cs = orig.map((c) => value(c, rev));
    const n = cs.length;
    const ranks = cs.map(rankOf);
    const same = ranks.every((r) => r === ranks[0]);
    const R0 = RANKS[rankOf(orig[0])];
    if (n === 1) return { type: 'single', n, key: cs[0], name: label(orig[0]) };
    if (n === 2 && same) return { type: 'pair', n, key: cs[1], name: 'Pair of ' + R0 + 's' };
    if (n === 3 && same) return { type: 'triple', n, key: ranks[0], name: 'Triple ' + R0 + 's' };
    if (n !== 5) return null;
    const flush = cs.every((c) => suitOf(c) === suitOf(cs[0]));
    const straight = ranks.every((r, i) => i === 0 || r === ranks[i - 1] + 1);
    const royal = flush && orig.map(rankOf).sort((x, y) => x - y).join() === '7,8,9,10,11'; // 10-J-Q-K-A suited
    const counts = {};
    for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
    const groups = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    let type = null, sub = 0;
    if (royal) { type = 'royalflush'; sub = cs[4]; }
    else if (straight && flush) { type = 'straightflush'; sub = cs[4]; }
    else if (groups[0][1] === 4) { type = 'four'; sub = +groups[0][0]; }
    else if (groups[0][1] === 3 && groups[1][1] === 2) { type = 'fullhouse'; sub = +groups[0][0]; }
    else if (flush) { type = 'flush'; sub = cs[4]; }
    else if (straight) { type = 'straight'; sub = cs[4]; }
    if (!type) return null;
    return { type, n, key: FIVE[type] * 100 + sub, name: NAMES[type], bomb: BOMBS.has(type) };
  }

  // Bombs (Four of a Kind, Straight Flush, Royal Flush) can be played on ANY trick; a bigger bomb beats a bomb.
  function beats(play, table) {
    if (!table) return true;
    if (isBomb(play) && !isBomb(table)) return true;
    if (isBomb(play) && isBomb(table)) return play.key > table.key;
    return play.n === table.n && play.key > table.key;
  }

  function combos(arr, k) {
    const out = [];
    const rec = (start, pick) => {
      if (pick.length === k) { out.push(pick.slice()); return; }
      for (let i = start; i <= arr.length - (k - pick.length); i++) { pick.push(arr[i]); rec(i + 1, pick); pick.pop(); }
    };
    rec(0, []);
    return out;
  }

  // every legal combination in a hand, weakest first within each size
  function allPlays(hand, rev) {
    const h = hand.slice().sort((a, b) => value(a, rev) - value(b, rev));
    const out = [];
    for (const k of [1, 2, 3, 5]) {
      for (const cs of combos(h, k)) {
        const c = classify(cs, rev);
        if (c) out.push({ cards: cs, ...c });
      }
    }
    out.sort((a, b) => a.n - b.n || a.key - b.key);
    return out;
  }

  // plays that are legal right now
  function legalPlays(hand, table, mustInclude, rev) {
    return allPlays(hand, rev).filter((p) => beats(p, table) && (mustInclude == null || p.cards.includes(mustInclude)));
  }

  // plays in a hand grouped by type, weakest first
  const TYPE_ORDER = ['single', 'pair', 'triple', 'straight', 'flush', 'fullhouse', 'four', 'straightflush', 'royalflush'];
  function playsByType(hand, table, mustInclude, rev) {
    const out = {};
    for (const t of TYPE_ORDER) out[t] = [];
    for (const p of allPlays(hand, rev)) {
      if (mustInclude != null && !p.cards.includes(mustInclude)) continue;
      out[p.type].push({ ...p, legal: beats(p, table) });
    }
    return out;
  }

  function penalty(cardsLeft) {
    if (cardsLeft >= 13) return cardsLeft * 3;
    if (cardsLeft >= 10) return cardsLeft * 2;
    return cardsLeft;
  }

  function sortHand(hand, bySuit, rev) {
    return hand.slice().sort((a, b) => (bySuit ? suitOf(a) - suitOf(b) || value(a, rev) - value(b, rev) : value(a, rev) - value(b, rev)));
  }

  return {
    RANKS, SUITS, SUIT_NAMES, MAX_SEATS, HAND_SIZE, TURN_SECONDS, ROUND_OPTIONS, SPEED_SECONDS, TWISTS, NAMES, TYPE_ORDER, playsByType,
    rankOf, suitOf, label, isRed, value, isBomb, deck, shuffle, classify, beats, allPlays, legalPlays, penalty, sortHand,
  };
});
