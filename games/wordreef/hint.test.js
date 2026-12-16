'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Rules = require('./shared/rules');
const { findBestMove } = require('./hint');

const DICT = new Set(['CAT', 'CATS', 'AT', 'TA', 'ACT', 'SAT', 'AS', 'BAT', 'TAB']);
const tile = (id, letter, blank = false) => ({ id, letter: blank ? '' : letter, value: blank ? 0 : 1, blank });

function check(board, mv) {
  const res = Rules.analyzeMove(board, mv.placements.map((p) => ({ ...p, value: 1, blank: false })), {});
  assert.ok(!res.error, res.error);
  for (const w of res.words) assert.ok(DICT.has(w.word), w.word);
}

test('empty board: best word covers the centre', () => {
  const board = Rules.emptyBoard();
  const mv = findBestMove(board, [tile('a', 'C'), tile('b', 'A'), tile('c', 'T')], {}, DICT);
  assert.ok(mv);
  assert.ok(mv.placements.some((p) => p.r === Rules.CENTER && p.c === Rules.CENTER));
  assert.strictEqual(mv.placements.length, 3);
  check(board, mv);
});

test('extends an existing word', () => {
  const board = Rules.emptyBoard();
  'CAT'.split('').forEach((L, i) => (board[7][6 + i] = { letter: L, value: 1 }));
  const mv = findBestMove(board, [tile('s', 'S')], {}, DICT);
  assert.ok(mv);
  assert.ok(mv.words.includes('CATS') || mv.words.includes('AS'));
  check(board, mv);
});

test('wild shell gets a real letter', () => {
  const board = Rules.emptyBoard();
  const mv = findBestMove(board, [tile('w', '', true), tile('b', 'A'), tile('c', 'T')], {}, DICT);
  assert.ok(mv);
  const w = mv.placements.find((p) => p.tileId === 'w');
  if (w) assert.match(w.letter, /^[A-Z]$/);
  check(board, mv);
});

test('no move returns null', () => {
  const board = Rules.emptyBoard();
  assert.strictEqual(findBestMove(board, [tile('q', 'Q'), tile('z', 'Z')], {}, DICT), null);
});
