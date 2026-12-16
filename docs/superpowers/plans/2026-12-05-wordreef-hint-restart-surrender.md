# Wordreef: Hint, Restart, Surrender, 10 Rounds — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add hints, host restart, surrender, and a 10-round cap to Wordreef versus.
**Architecture:** Server-authoritative. The new `games/wordreef/hint.js` solver finds the best legal move by checking candidates with `Rules.analyzeMove` and the dictionary. The new socket messages are `hint`, `restart` and `surrender`. The client drops hint tiles onto the board as pending tiles.
**Tech Stack:** Node, ws, vanilla JS. Tests use `node --test`.
**Spec (approved in chat 2026-12-05):**
- Hints: 3 per player per game. A hint places your best word as pending tiles, and you can play it or recall it. If no word is found, the hint is not used up.
- Restart: host only, with a confirm. It starts a fresh game with the connected players and sends no leaderboard report.
- Surrender: asks to confirm first.
  - 2 players: the other player wins.
  - 3+ players: the surrendering player is out and skipped, and the last one standing wins.
  - Boss mode: team defeat.
- The versus game ends after round 10, and the highest score among players who haven't surrendered wins. Leftover shells and bounties still count. The UI shows "Round N/10".

## Review Focus
- Hint on an empty board must cover the ★ centre. (test)
- A hint with a wild shell must choose a letter. (test)
- A surrendered player must never get a turn and must never be the winner.
- The round cap must not fire twice, or one round early.
- Restart and surrender must ignore spectators and non-hosts.

### Task 1: Hint solver
**Files:** create `games/wordreef/hint.js` and `games/wordreef/hint.test.js`.
**Produces:** `findBestMove(board, rack, opts, dict) -> null | { placements: [{tileId, r, c, letter}], words: [string], total: number }`. `opts` is passed straight to `analyzeMove`.
- [ ] Tests: empty board plus rack CAT → the placements include (7,7) and the words are in dict. Board with CAT plus rack S → a valid move. Rack with a blank → the letter is A–Z.
- [ ] Implement it with maximal line segments that touch an anchor, plus a dictionary index by length/position/letter.
- [ ] Run `node --test games/wordreef` and expect PASS.

### Task 2: Server messages and round cap
**Files:** `games/wordreef/server.js`, `games/wordreef/shared/rules.js` (`MAX_ROUNDS = 10`).
- [ ] Add player `hints` and `surrendered` fields. The state exposes `hints`, `surrendered` and `maxRounds`.
- [ ] Add the `hint`, `restart` and `surrender` handlers. `beginTurn` skips surrendered players. `advanceIndex` sets `pendingEnd = 'rounds'` after round 10, and `finishGame` handles 'rounds' and 'surrender'.

### Task 3: Client
**Files:** `public/index.html`, `client.js`, `style.css`.
- [ ] Add a 💡 Hint (n) button to the actions, plus top-bar 🏳️ and 🔄 buttons (🔄 for the host only) that open a confirm modal. Show "Round N/10", and show surrendered players greyed out with 🏳️.
- [ ] Test it in the preview with two tabs.
