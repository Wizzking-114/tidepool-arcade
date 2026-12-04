# Tidepool Arcade

One server, many party games for playing with friends in the browser. Make a room, send the link in Discord, and play.

## Run it

```powershell
cd game-hub
npm start
```

Open http://localhost:3300. Pick a name and avatar once, then create a room or type a room code to join. Friends on the same Wi-Fi can use the "On your network" address the server prints.

## Games

| Game | Players | Folder |
|---|---|---|
| 🐚 Wordreef: word tiles, Versus + Boss Raid | 1–8 | `games/wordreef/` |
| 🃏 Big Two: bombs, twists, missions, bots | 2–4 | `games/bigtwo/` |
| 🦈 Who's the Shark?: social deduction with sharks, Diver, Medic and Pufferfish, plus day votes | 4–12 | `games/shark/` |
| 🎨 Doodle Reef: draw & guess, timed hints, custom words, no-spoiler chat | 2–12 | `games/doodle/` |
| 💦 Splash!: colour-matching shedding card game (UNO-style, original cards), bots | 2–6 | `games/splash/` |
| 💎 Coral Drop: falling-gem puzzle (pop 4+, chains, sand attacks), solo or versus | 1–6 | `games/coraldrop/` |
| 🎱 Reef Bingo: C-O-R-A-L cards, auto caller, golden balls, patterns, bots | 1–30 | `games/bingo/` |

Splash! and Coral Drop are original games in the same style as UNO and Tetris. They use their own names, cards, pieces and art, because those two games are trademarked.

## Big Two rules used

- Ranks go 3 < 4 < … < K < A < 2, and suits break ties: ♦ < ♣ < ♥ < ♠.
- The lowest card dealt opens round 1 and must be in the first play. That is 3♦, unless it wasn't dealt (with fewer than 4 players). After that, the winner of the last round leads.
- You can play singles, pairs, triples and 5-card hands: straight < flush < full house < four of a kind (+1) < straight flush < **royal flush** (10-J-Q-K-A of one suit, the top hand). Straights follow the 3→2 order with no wrap-around, so J-Q-K-A-2 is the highest.
- Passing doesn't lock you out. When everyone else passes, the last player to play leads.
- Losers pay 1 point per card left, doubled with 10 or more and tripled if they never played. The winner collects everything.
- Turns are 30 s. Bots fill empty seats, and a disconnected player is put on autopilot after 8 s.
- **💣 Bombs:** Four of a Kind, Straight Flush and Royal Flush can be played on ANY trick, even a single 2. A bigger bomb beats a smaller one.
- **🎴 Round twists:** one is flipped at the start of every round: Classic, Revolution (3 high, 2 low), Reverse, Speed (10 s turns), Double Stakes, or Lucky Suit (+1 per card of that suit). The host can turn twists off in the lobby.
- **🔥 Hot hand:** win tricks back-to-back for +2/+4/+6.
- **🎯 Secret missions:** 2 per player, paid out and revealed at the end of the match.
- **Glow-up:** casino lighting, chips that fly to the round winner, a coin shower for the champion, avatar reactions (😱 when bombed, 😈 for the bomber, 💦 when low on cards, 🔥 streaks), 4 table themes and 4 card backs (🎨), and generated lounge music that speeds up when someone has one card left (🎵).
- Hand-finder chips (Pair, Flush, Full House…) pick cards for you and only show hands that can beat the table on your turn.
- Every hand type has its own callout and effect. The Royal Flush gets golden rays, a crown and confetti. The ✨ button in the top bar turns card animations down.
- Test switches: `BIGTWO_FAST=1` makes bots move instantly, `BIGTWO_TWIST=revolution` forces a twist, and `BIGTWO_RIG=bomb` deals the first human four 5s.

## How it fits together

- `server/index.js` serves the hub page, each game's files at `/games/<id>/`, and each game's WebSocket at `/ws/<id>`. It also keeps one shared list of room codes, so the hub can find any room:
  - `GET /api/room/ABCD` tells you which game a room code belongs to.
  - `GET /api/rooms` lists the live rooms shown on the hub.
- `server/catalog.js` holds the game list and the profile avatars. The server and the hub page both use it.
- Each game in `games/<id>/` has:
  - `server.js`, a module that exports `init(hub)` and `handleConnection(ws)`, and asks the hub for room codes with `hub.newCode()` and `hub.register()`
  - `public/`, the game's own page
  - an optional `shared/rules.js`, served at `/games/<id>/rules.js`
- The hub stores the player's profile in the browser (`arcade.name`, `arcade.avatar`). Games read it, so nobody has to type their name twice.
- `server/roomkit.js` handles the room plumbing every game shares: join and rejoin, host, spectators, bots, broadcast and cleanup. `public/kit.js` does the same in the browser: identity, connecting, toasts, sounds and confetti. Splash!, Coral Drop and Reef Bingo are built on both.
- Test switches: `BINGO_FAST=1`, `SPLASH_FAST=1` and `DOODLE_FAST=1` and `SHARK_FAST=1` speed up the caller and the bots.
- To add a game, make its folder, add it to `catalog.js` with `ready: true`, and restart.

The original standalone Wordreef in `../word-game/` is unchanged and still works on its own.

## Leaderboard

The hub shows a live leaderboard (this week and all time, for all games or one game). Each finished match with **2 or more real players** earns points: 1st place = 10, 2nd = 5, 3rd = 3, plus 1 for playing. Players are told apart by a random ID stored in their browser (`arcade.uid`).

Where scores are kept:
- **Upstash Redis (recommended):** set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` as environment variables (on Render: Settings → Environment). Scores then survive restarts.
- **Otherwise:** they go in a local `data/stats.json` file. That works on your PC, but on Render's free plan it resets whenever the server sleeps or redeploys.

## Put it online (free, on Render)

1. Push this `game-hub` folder to a GitHub repository.
2. On https://render.com, choose **New → Blueprint** and pick that repository. Render reads `render.yaml` and creates a free web service called **tidepool-arcade**.
3. When the deploy finishes you get a link like `https://tidepool-arcade.onrender.com`. Share that link in Discord.

Notes for the free plan:
- The server sleeps after about 15 minutes with no visitors. The next visitor waits 30–60 seconds while it wakes up.
- Rooms live in memory, so a restart or redeploy ends any games in progress.
- Every push to the repository redeploys the site automatically.
