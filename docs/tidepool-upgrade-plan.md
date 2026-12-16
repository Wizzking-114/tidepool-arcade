# Tidepool Arcade — Game-Design Upgrade Plan

*Researched 17 Dec 2026, using the "make Claude learn game design" method: retention, gameplay loops, UI, monetization, fun.*

## Where Tidepool stands today

**What it already does well** (several things top games stress):
- 9 original multiplayer games, all in one hub
- Invite links, room codes and rejoin after a disconnect
- Spectators and bots, so a room never feels empty
- Accounts with a weekly and all-time leaderboard (1st = 10 pts, 2nd = 5, 3rd = 3, +1 for playing)
- Phone-friendly layouts

**What's missing:** a reason to come back tomorrow. Tidepool has a strong **core loop** (play a match with friends), but almost no **meta loop**: nothing grows, unlocks or carries over between sessions apart from leaderboard points. Every source I read says that's the gap that separates "fun once" from "played every week".

## What the research says (summary)

| Topic | Key lesson | Why it fits Tidepool |
|---|---|---|
| Social play | Roblox devs cite +70% retention when players play with friends. Discord says engagement rises when players are in voice together. | Your players are Discord friends, so this is your biggest strength. Build on it. |
| Co-op | One Discord case study saw +50% new-player retention from co-op modes vs PvP (treat the number cautiously). | All 9 games are competitive. One co-op mode would fill a gap. |
| First 30 seconds | GDC "30-Second Roblox Rule": hook players fast. Removing the tutorial raised D1 retention. Let friends teach. | Join with a link and be in a match within 30 s. No rules wall. |
| Short goals | Daily and weekly challenges give every session a target. | Easy to add on top of the existing stats system. |
| Layered progression | Short (match), medium (daily missions), long (account level, collection). | Tidepool only has short and leaderboard. Add medium and long. |
| Early sessions | Head Ball 2: players who finished 8–10 matches in days 1–3 stayed long-term. | Make the first matches fast and fun, and use bots to fill empty seats. |
| Monetization | Cosmetics only. No pay-to-win, no fake FOMO, especially with younger players. | Optional. Earn everything by playing first. |
| Shareable moments | Let players share fun moments (images and GIFs), but only real ones. | End-of-match cards to post in Discord. |

## The upgrade plan

### Phase 1: A reason to come back (highest impact, about 1–2 sessions)

1. **Shells currency + account level.** Every match earns Shells (more for winning and for playing with friends). Shells raise your Reef Level (1–50). The level shows next to your name everywhere.
2. **Daily Tide missions.** Three missions a day, reset at midnight Brunei time. Examples: "Win a Big Two round with a bomb", "Guess 5 doodles", "Play 2 different games". A bonus for finishing all three.
3. **Streak with a safety net.** Tracks days played in a row, with one free "skip day" a week so a missed day doesn't feel like punishment.
4. **Weekly Reef Cup.** The existing weekly leaderboard becomes a named event with a winner's badge on the hub every Monday. The Monday reset gives everyone a fresh start.

### Phase 2: Make it feel like *yours* (cosmetics loop)

5. **Unlockable cosmetics bought with Shells.** New avatars beyond the 16 emoji, name colours, profile frames, card backs (Big Two, Splash!), Wordreef tile skins, Doodle brush colours. Everything earnable by playing.
6. **Trophy shelf on your profile.** Achievements per game ("Royal Flush", "Shark survivor ×10", "Coral combo ×6"). A collection gives long-term goals.
7. **Season Pass (free).** A 4-week track of 30 tiers unlocked by Shells, with themed rewards. You can decide later whether to add a paid tier. If you do, make it cosmetics only.

### Phase 3: Social glue (your biggest advantage)

8. **Friends + "who's online".** See which friends are in the arcade and join their room in one click.
9. **Party mode.** The host picks a playlist (for example Doodle → Splash! → Shark). The group moves between games without new codes, and a combined party score crowns a winner at the end.
10. **Co-op game or mode.** For example, a "Reef Defence" co-op round in Coral Drop where everyone fights rising sand together, or a team mode in Wordreef.
11. **Share cards.** After a match, generate an image (winner, best play, funny stat) with a "Copy for Discord" button.

### Phase 4: First-time player experience

12. **30-second rule audit** for every game: link → name → playing in 30 s or less. Replace rule pages with a 3-step "how to play" overlay plus a "learn as you play" hint on the first turn.
13. **Quick Play button.** Joins any open public room, or starts one with bots, so a solo visitor is never stuck in an empty lobby.
14. **Keep the Render server awake** during your usual play times (the free plan sleeps after ~15 min, and a 50 s first load loses new players). A cheap paid plan or a scheduled ping fixes this.

### Phase 5: Monetization (only if you want it, and only after Phases 1–3)

- **Best fit:** optional cosmetic packs and a paid Season Pass tier, plus a "supporter" badge for donors (Ko-fi style).
- **Avoid:** loot boxes, pay-to-win, paid streak repairs, fake countdown timers. Many players are likely young, and Brunei/regional payment rules apply. A small community's trust is worth more than the income.
- **Before any payments:** Upstash must be connected so accounts persist, and you'd need a payment provider. That's a decision for you to make.

## Measure it

Add simple counters to `server/stats.js`: daily active players, **D1 / D7 retention** (Roblox's core metrics), matches per player per day, and the most-played game. Then you can see whether each phase worked rather than guessing.

## Recommended order

Phase 1 (#1–4) → #14 (keep awake) → #13 (Quick Play) → Phase 2 cosmetics → #9 Party mode → the rest.

## Sources

- [Roblox — Recommended strategies](https://create.roblox.com/docs/get-started/strategies)
- [Roblox — Design for Roblox](https://create.roblox.com/docs/production/game-design/design-for-roblox)
- [GDC — The 30 Second Roblox Rule](https://gdcvault.com/play/1034302/The-30-Second-Roblox-Rule)
- [Roblox DevRel — How social loops keep players playing](https://medium.com/@RobloxDevRel/from-the-devs-how-social-loops-keep-players-playing-6b24b299c124)
- [Roblox dev — First impressions and retention](https://medium.com/roblox-developer/from-the-devs-the-importance-of-first-impressions-on-player-retention-by-silky-dev-e63a90291279)
- [Game Developer — Roblox devs on socialization](https://www.gamedeveloper.com/design/roblox-devs-say-socialization-is-what-makes-the-creator-led-sandbox-tick)
- [Google Play — Understanding games that retain](https://medium.com/googleplaydev/understanding-games-that-retain-1847b16c86a7)
- [Game Developer — Designing daily rewards](https://www.gamedeveloper.com/business/the-science-craft-of-designing-daily-rewards-and-why-ftp-games-need-them)
- [PocketGamer.biz — 6 tips to boost F2P retention](https://www.pocketgamer.biz/6-tips-to-boost-your-f2p-game-retention)
- [Discord — Activity design patterns](https://docs.discord.com/developers/activities/design-patterns)
- [Discord — Mojiworks case study](https://discord.com/build-case-studies/mojiworks)
- [Built In — Jackbox design principles](https://builtin.com/articles/jackbox-games-design-party-pack)
- [Game Developer — Defining free-to-play ethics](https://www.gamedeveloper.com/game-platforms/defining-free-to-play-ethics)
- [Wayline — Ethical microtransactions for indie devs](https://www.wayline.io/blog/ethical-microtransactions-guide-indie-game-developers)
- [Colyseus docs (reconnect / spectator / matchmaking patterns)](https://docs.colyseus.io/)
