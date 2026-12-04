// Splash! rules — an original sea-themed shedding card game (match colour or symbol, empty your hand).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SplashRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const COLORS = [
    { name: 'Coral', hex: '#ff5d6c', dark: '#b8283c' },
    { name: 'Kelp', hex: '#34c77b', dark: '#13804a' },
    { name: 'Sun', hex: '#ffc233', dark: '#c98a00' },
    { name: 'Lagoon', hex: '#3fa1f5', dark: '#1a5fb0' },
  ];
  const KINDS = {
    num: { name: 'Number' },
    sting: { name: 'Sting', icon: '🪼', desc: 'Next player is stung and skips a turn.', pts: 20 },
    current: { name: 'Current', icon: '🌀', desc: 'Play changes direction.', pts: 20 },
    net: { name: 'Net +2', icon: '🕸️', desc: 'Next player draws 2 — unless they stack another Net.', pts: 20 },
    rainbow: { name: 'Rainbow Pearl', icon: '🌈', desc: 'Wild: pick the next colour.', wild: true, pts: 40 },
    kraken: { name: 'Kraken +3', icon: '🦑', desc: 'Wild: pick a colour, next player draws 3 — unless they stack a Kraken.', wild: true, pts: 50 },
    swap: { name: 'Swap Shell', icon: '🐚', desc: 'Wild: pick a colour and swap hands with any player.', wild: true, pts: 50 },
  };
  const HAND = 7, MAX_SEATS = 6, TURN_SECONDS = 25, ROUND_OPTIONS = [1, 3, 5];

  function deck() {
    const d = []; let id = 0;
    for (let c = 0; c < 4; c++) {
      for (let v = 1; v <= 9; v++) for (let k = 0; k < 2; k++) d.push({ id: id++, color: c, kind: 'num', value: v });
      for (const kind of ['sting', 'current', 'net']) for (let k = 0; k < 2; k++) d.push({ id: id++, color: c, kind });
    }
    for (let k = 0; k < 4; k++) d.push({ id: id++, color: null, kind: 'rainbow' });
    for (let k = 0; k < 3; k++) d.push({ id: id++, color: null, kind: 'kraken' });
    for (let k = 0; k < 2; k++) d.push({ id: id++, color: null, kind: 'swap' });
    return d;
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const isWild = (c) => !!KINDS[c.kind].wild;
  const points = (c) => (c.kind === 'num' ? c.value : KINDS[c.kind].pts);

  // can `card` go on the pile right now?
  function canPlay(card, top, curColor, pending) {
    if (pending && pending.amount) return card.kind === pending.kind;
    if (isWild(card)) return true;
    if (card.color === curColor) return true;
    if (!top) return true;
    if (card.kind === 'num' && top.kind === 'num') return card.value === top.value;
    return card.kind !== 'num' && card.kind === top.kind;
  }
  const label = (c) => (c.kind === 'num' ? `${COLORS[c.color].name} ${c.value}` : isWild(c) ? KINDS[c.kind].name : `${COLORS[c.color].name} ${KINDS[c.kind].name}`);

  return { COLORS, KINDS, HAND, MAX_SEATS, TURN_SECONDS, ROUND_OPTIONS, deck, shuffle, isWild, points, canPlay, label };
});
