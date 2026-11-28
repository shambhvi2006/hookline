# Hookline

![Hookline](https://raw.githubusercontent.com/shambhvi2006/hookline/main/media/1-hookline.png)

**Hold to grab. Let go to fly.** A one-button swinging game that runs inside Reddit posts. A new course across the city every day, the same for everyone. Built for Reddit's Game of the Day Hackathon 2026 on Devvit Web.

- **Daily course:** six levels generated from the date, with a daily twist (wind, low gravity, blackout, rush hour, star shower). Race ghosts of your best run and today's top players; the graveyard shows where everyone died.
- **Sections:** Endless and the daily are built from obstacle sections (spikes, cranes, colour gates, gusts, flood).
- **Modes:** seven packs of 12 levels (Flood, Spike Alley, Colour Rush, Moon Swing, Crane Chaos, Gusty Heights, Lights Out), unlocked with stars.
- **Daily rewards:** a 7-day calendar of free coins for coming back.
- **Endless:** one endless city per day that gets harder the further you go. Daily distance board.
- **Community levels:** build a level, clear it yourself to publish it as its own Reddit post. Fastest and hardest boards.
- **Daily post:** posted automatically at 00:00 UTC with a recap of yesterday; the feed card shows today's leaders and your streak.
- **Coins and powers:** earn coins by playing; buy and upgrade Super Jump, Air Dash, Shield and Long Rope; carry one into Endless or a community level. The daily race stays equal.
- **Your swinger:** six body shapes, ten faces, colours, patterns, headwear, ropes and trails, or draw your own 16×16 pixel character. Earn new skies for the city.
- **Every run feels good:** a melody that builds with each grab, a flow combo, near misses, daily medals, a rival ghost, and a one-tap share card for the comments.

Every run is re-simulated on the server from its input log (the simulation is deterministic), and every generated course and endless zone is solved by a bot before anyone sees it.

## Run it

Needs Node 24.

```bash
npm install
npm run dev        # playtest on your test subreddit (see devvit.json "dev")
```

Local preview without Reddit (no server features):

```bash
npm run build
python3 -m http.server 5174 --directory dist/client   # open http://localhost:5174/game.html
```

Checks: `npm run test:types`, `npm run lint`, `npm run test:unit`. Print a day's course: `npm run course -- 2026-11-23`.

## Layout

- `src/shared/sim/`: deterministic physics, course generator, solver bot, endless city, community level format
- `src/shared/service/`: server game logic over a small KV interface (unit-tested with an in-memory KV)
- `src/server/`: Hono routes, Redis adapter, Reddit calls (posts, comments, scheduler)
- `src/client/`: Phaser scenes (game, swinger creator, level builder, leaderboards) and the feed card

Design notes: `SPEC.md`, `CLAUDE.md`. Submission draft: `DEVPOST.md`.

Made with Phaser, Hono, Vite and TypeScript. All art is drawn in code.
