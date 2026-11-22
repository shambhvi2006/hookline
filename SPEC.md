# Hookline — Game Design Spec (v1)

> One-line pitch: **Hold to grab. Let go to fly.** A new swinging course every day, the same for everyone. Easy to start, brutal to finish. Build your own swinger and race the whole subreddit's ghosts.

---

## 1. Core loop (10 seconds to learn, weeks to master)
1. Open today's post → see today's world, today's #1 time, your best, your streak.
2. Tap Play → you're swinging within 1 second.
3. Die → one tap → swinging again (< 300 ms).
4. Finish → your time, your rank, gap to #1, "share result" comment button.
5. Come back tomorrow → new course, new world, streak continues, maybe a new unlock.

A run is **15–30 seconds**. A day's course is the same for every player and every attempt. No randomness during play.

---

## 2. Controls
Designed for one thumb, with an optional two-thumb choice for skilled players.

| Input | Action |
|---|---|
| **Hold anywhere / Space** | Grab the **auto-target** hook (best reachable hook ahead). Release to let go. |
| **Tap-hold left half / ← key** | Grab the **high** option (higher hook = bigger, slower arc). |
| **Tap-hold right half / → key** | Grab the **far** option (farther hook = flatter, faster line). |

- At any moment the game shows **up to 3 reachable hooks**, each with a small marker: **◀ high**, **● auto**, **▶ far**. If only one is reachable, all inputs grab it.
- Beginners just hold anywhere. Experts pick lines with left/right. This is where the skill ceiling and route discovery come from ("the left route through the gauntlet is 0.8 s faster").
- First 3 attempts ever: contextual hints "Hold!" near the target, "Let go!" on the upswing (already in the prototype).
- Rope physics from the prototype: gravity 1500, rope only pulls (slack allowed), slow reel-in (55 px/s, min length 70), max speed 1150, range 235. Tune from there.

---

## 3. Camera & readability ("see where you're going")
- **Look-ahead camera:** player sits at ~30% from the left; the camera leads in the direction of velocity so you see ~1.5 screens ahead.
- **Dynamic zoom:** zooms out smoothly at high speed (down to ~0.7×) and back in when slow, so fast sections stay readable.
- **Vertical freedom:** courses are taller than one screen (buildings of different heights, hooks high and low). Camera follows vertically with damping and a dead zone.
- **Off-screen indicators:** arrows at the screen edge for the next 2 hooks if they're off-screen.
- **Route preview:** on the start screen, a 2-second fly-through of the whole course (skippable) so players see what's coming.
- **Progress bar** at top: you, your best (blue), today's #1 ghost (gold), community death marks (faint red), your deaths (bright red).

---

## 4. The world: buildings are the level
Each course is a generated skyline. Geometry types:
- **Buildings:** rectangles from the ground. **Rooftops are safe** to land and run on briefly (gives breathing room and route choice). **Hitting a wall side = death.**
- **Hooks:** on rooftops (antennas, cranes, water tanks), on balconies, on floating objects (drones, balloons, lanterns) — style depends on the world.
- **Hazards (later sections):** spiked billboards, spinning fans, moving cranes (moving hooks), wind gusts zones (push, shown with streaks), collapsing ledges.
- **The drop:** falling below the street level = death.
- **Finish gate** at the end, plus 2–3 **split gates** along the way (show split time vs your best and vs #1 — very motivating).

### Difficulty curve (per course)
| Section | % of course | Feel |
|---|---|---|
| Warm-up | 0–15% | Hooks close and high, no hazards. Almost impossible to die. |
| Easy street | 15–30% | Wider gaps, first rooftop landing. |
| First spikes | 30–45% | Low buildings with spiked tops, first route choice. |
| Moving parts | 45–65% | Moving hooks, wind. |
| The gauntlet | 65–85% | Narrow gaps between towers, precise releases. |
| Last stretch | 85–100% | Everything at once. Few people see the finish. |

Section names show on screen and in the death message ("Died at The Gauntlet").

---

## 5. Auto-generated courses (daily content without hand-making levels)
- `generateCourse(seed, worldId)` builds the skyline + hooks + hazards following the difficulty curve. Seed = hash of the date (UTC) + post id.
- **Solvability guarantee:** a **solver bot** (deterministic policy + small search over release timings and left/right choices) must finish the course. If it fails, re-seed (`seed#1`, `seed#2`, ...). Cap at 60 tries; fall back to a known-good seed. The bot's best run becomes the "par ghost".
- **Difficulty check:** also run ~100 *noisy* bots (random timing jitter). Reject courses where < 5% or > 60% of noisy bots finish. This keeps every day "hard but fair". Their death positions seed the graveyard on day one before real players arrive.
- **Endless mode** (unlocked after first finish): infinite course from a random seed, score = distance. Practice + a separate leaderboard.
- **Weekly special (stretch):** Sunday "Marathon" course, 3× longer.

---

## 6. Worlds (the daily theme)
The daily world rotates through the week. Each world changes palette, skyline art, hook objects, rope style, particles and one gentle physics twist. All original.

| World | Look | Hooks | Twist |
|---|---|---|---|
| **Neon Night** | Deep blue night city, pink/teal neon signs | Antennas, neon signs | None (baseline) |
| **Monsoon Rooftops** | Dusk orange-purple, rain, water tanks, clotheslines | Water tanks, clothesline poles | Rain makes ropes slightly slippery (reel-in slower) |
| **Canopy** | Jungle green, mist, temple ruins | Branches, vines | Vines can be grabbed anywhere along them |
| **Orbit Yard** | Space station, stars, metal | Docking rings, drones | Lower gravity (0.7×) |
| **Sakura Heights** | Pastel pink hills, pagodas, lanterns | Lanterns | Petal wind gusts |
| **Desert Wires** | Sunset sand, cable cars, cacti towers | Cable-car stations | Heat shimmer zones push you up |

Mon–Sat rotate; Sunday = Marathon in a random world.

---

## 7. Characters — build your own swinger (customisation)
Players create **their own original swinger**. It appears in their runs, **as their ghost in other people's runs**, on the leaderboard, and on their share card. This is the "personal" hook and a big part of the Reddit identity.

### Character creator (layered, drawn in code)
| Layer | Options at launch |
|---|---|
| Body shape | Round, Tall, Small (hitbox identical for all — cosmetic only) |
| Suit colours | Primary + secondary from a 16-colour palette |
| Pattern | Plain, stripes, stars, dots, lightning, circuit, flames, waves |
| Face | Mask with eye shapes (round, sharp, sleepy, visor), or open face with skin tone |
| Hair / headwear | None, spiky, ponytail, bun, beanie, cap, horns, antenna |
| Rope | Colour + style (cord, chain, vine, laser) |
| Trail | Spark, ribbon, bubbles, petals, pixels, comet |
| Win pose | Flip, wave, dab, bow |

- **Fair play:** everything is cosmetic. Same hitbox and physics for all.
- **Unlocks give reasons to return:** start with a good basic set; unlock more by playing:
  - First finish → trail "comet"
  - 3-day streak → pattern "lightning"
  - 7-day streak → rope "laser"
  - Top 10 any day → gold suit colour (shown with a small crown)
  - Die 100 times total → "Phoenix" trail (funny, rewards persistence)
  - Finish every world once → pattern "world map"
- **Randomise button** and 4 starter presets (original names: *Kite*, *Mira*, *Bolt*, *Fern*) so players can start instantly and customise later.
- No free-text names or images (moderation-safe). Display name = Reddit username.
- **IP guard:** no preset or pattern combination should be named after or deliberately recreate a famous hero. Presets use original silhouettes and colour pairings.
- Storage: a compact JSON per user in Redis (`user:{id}:look`), validated server-side against allowed option ids.

---

## 8. Ghosts, leaderboard, community (the Reddit-y part)
- **Ghosts:** you race (1) your best run, (2) today's #1, (3) optionally a random player near your rank ("rival ghost"), each drawn as *their own custom swinger* with a name tag. Max 3 ghosts on screen.
- **Ghost storage:** store **input logs** (timestamps of press/release + which option), not positions. Replay through the deterministic sim to draw ghosts. Tiny payloads.
- **Anti-cheat:** server re-simulates the submitted input log with the shared sim and the day's seed; only the server-computed time is recorded. Reject impossible logs.
- **Daily leaderboard:** finished times first (fastest), then furthest % for non-finishers. Tabs: Today / Streaks / All-time wins.
- **Graveyard:** every death position stored in a histogram per course. Shown as red marks on the progress bar and as small tombstones in the world (toggleable). Today's deadliest section shown on the splash: "💀 The Gauntlet has claimed 1,204 runs today" (use an icon drawn in code, not an emoji, in-game).
- **Share result:** button posts a comment from the user (with their consent) like:
  `Hookline Day 12 · Neon Night — finished 18.42s (rank 37) after 23 attempts. Nemesis: The Gauntlet.`
  No spoilers needed since the course is visible to all.
- **Daily post:** a scheduled job creates the new post at 00:00 UTC titled e.g. `Hookline · Day 12 · Monsoon Rooftops`. The previous day's post pins the top 3 in a comment.
- **Streaks:** consecutive days with at least one attempt; shown on splash and leaderboard.

---

## 9. Screens
1. **Splash (inline in feed):** animated tiny preview of today's world with a ghost swinging, today's #1 time, your best + streak, big **Play** button. Must load fast and look great in the feed — it's the first impression for judges and players.
2. **Menu (expanded):** Play · Swinger (creator) · Leaderboard · How to play (3 short animated cards).
3. **Play:** HUD = timer, section name, progress bar with markers, split deltas. Pause only via a small button (no accidental pauses).
4. **Death overlay (non-blocking):** "% reached · Died at <section> · best X%" and "hold to go again". Holding immediately restarts.
5. **Finish screen:** time, rank, gap to #1, new unlocks, Share, Watch #1 replay, Retry.
6. **Swinger creator:** live preview swinging on a mini hook, layer tabs, locked items show how to unlock.

---

## 10. Game feel checklist ("juice")
- Rope snap sound + tiny camera kick on grab; whoosh on release scaled by speed.
- Speed lines and trail length scale with velocity; slight FOV/zoom-out at top speed.
- **Near-miss slow-mo** (0.15 s at 50% speed) when passing within 6 px of a hazard, with a "close!" pop.
- Perfect release bonus: if released within the optimal window (computed by the sim), a small "perfect" sparkle (purely feedback; time is the score).
- Death: freeze 80 ms, burst particles, light shake, then instant reset.
- Split gate: green/red delta flash vs your best.
- Sounds made with Web Audio (synth blips) or a tiny original SFX set; global mute toggle remembered.
- Respect `prefers-reduced-motion` (disable shake/slow-mo).

---

## 11. Server API (Hono) — sketch
| Route | Purpose |
|---|---|
| `GET /api/today` | seed, worldId, course version, par ghost log, top-3 ghost logs + looks, graveyard histogram, user best/streak/look/unlocks |
| `POST /api/run` | `{inputs, finished, attemptNo}` → server re-sim → store best, update leaderboard, graveyard, streak, unlocks → returns rank + new unlocks |
| `GET /api/leaderboard?tab=` | top 50 + user's own row |
| `GET/POST /api/look` | read/save validated character look |
| `POST /api/share` | post the result comment as the user (only on explicit tap) |
| Scheduler `daily-post` | create today's post, pin yesterday's top 3 |

Redis keys (per post/day): `lb:{day}` (sorted set), `best:{day}:{user}`, `ghost:{day}:{user}`, `grave:{day}` (hash of buckets), `streak:{user}`, `user:{user}:look`, `user:{user}:unlocks`, `attempts:{day}:{user}`.
Batch graveyard updates (bucket counts) to keep writes cheap.

---

## 12. Scope plan (what ships when)
- **Must ship:** deterministic sim, generator + solver, 3 worlds, character creator with 5+ options per layer and 6 unlocks, ghosts (best + #1), leaderboard, graveyard, daily post scheduler, splash, share comment, mobile polish, sound.
- **Should ship:** left/right route choice markers, split gates, endless mode, 6 worlds, rival ghost.
- **Could ship:** Sunday marathon, realtime "X players swinging now", replay viewer.
- **Won't ship:** free-text input, user-uploaded art, paid items.

---

## 13. Submission checklist (Devpost)
- App uploaded to developers.reddit.com with a good listing; public demo post in a test subreddit with several days of history (seed a few days ahead).
- 2–3 minute video: hook in first 5 s (a gorgeous fast swing), creator, ghosts, graveyard, daily post.
- Write-up mapped to the 4 judging criteria. Mention determinism + server-side replay verification and the solvability-verified generator (strong technical story).
- No copyrighted names anywhere.
