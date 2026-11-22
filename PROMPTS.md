# How to build Hookline with Claude Code — step-by-step prompts

## Before you start (5 minutes)
1. Install **Node 22**.
2. Create the project yourself (the wizard needs you):
   ```
   npm create devvit@latest --template=phaser
   ```
   Follow the wizard, connect your Reddit account, then run `npm run dev` once to confirm the starter game shows up in your test subreddit.
3. Copy these files into the project root: `CLAUDE.md`, `SPEC.md`, `PROMPTS.md`, and the `reference/` folder.
4. `git init && git add -A && git commit -m "starter + design docs"` (if the template didn't already).
5. Open Claude Code in the project folder.

## How to work with Claude Code (important)
- **One phase per session**, paste the prompt for that phase as-is. Start each with **plan mode** (Shift+Tab) so it shows a plan before editing; approve or adjust.
- After each phase: play it yourself with `npm run dev` on your phone **and** laptop, then commit.
- If something feels off, describe the *feeling*, not the code: "release feels floaty", "I can't see the next hook in time". Then ask it to tune constants and explain what it changed.
- If Claude Code is unsure about a Devvit API, tell it: *"Check the installed @devvit packages' type definitions and README before writing this."*
- Keep `CLAUDE.md` up to date: when you make a decision, ask Claude Code to add it there.

## Suggested calendar (Kiroween is due Dec 4)
| Dates | Phases |
|---|---|
| Nov 22–23 | 1, 2, 3 |
| Nov 24–26 | 4, 5 |
| Nov 27–29 | 6, 7 |
| Nov 30–Dec 1 | 8 |
| Dec 2–4 | light work (Kiroween) — playtest with friends, collect feedback |
| Dec 5–6 | 9 (polish from feedback) |
| Dec 7–8 | 10 (submission), submit by Dec 8 evening IST to be safe |

---

## Phase 0 — orientation
```
Read CLAUDE.md, SPEC.md and PROMPTS.md, and look through the starter template and reference/swing-prototype.html.
Don't write code yet. Give me:
1) a short summary of how the template is structured (client, server, devvit.json, build/dev scripts),
2) where each part of SPEC.md will live in this codebase,
3) any risks or Devvit limits you see for this design,
4) questions you need me to answer.
Then update the "Code layout" section of CLAUDE.md to match the real template.
```

## Phase 1 — deterministic simulation core (shared)
```
Implement the deterministic simulation in src/shared/sim/, ported from reference/prototype-core.js:
- fixed timestep 1/120s, seeded mulberry32 RNG, no Math.random or Date anywhere in shared/
- state: player (pos, vel, attached hook, rope length), time, alive/finished
- step(state, input) where input = { hold: boolean, choice: 'auto' | 'high' | 'far' }
- reachable-hook selection that returns up to 3 options: high, auto, far (SPEC §2)
- collisions: buildings (rooftop = safe landing surface, wall sides = death), spikes, below-street = death, finish gate
- an input-log format: array of {t (step index), hold, choice} changes only
- replay(seed, worldId, inputLog) → { finished, timeSteps, maxX, deathX, deathSection }
Add vitest tests: same inputs give identical results across 100 runs; replay of a recorded log reproduces the exact time; physics constants match the prototype.
Don't build any rendering yet. Show me test output.
```

## Phase 2 — course generator + solver bot
```
Implement generateCourse(seed, worldId) in src/shared/sim/ following SPEC §4–5:
skyline of buildings with varied heights, hooks on rooftops/objects, hazards appearing by section, difficulty curve and section names, finish + 3 split gates.
Implement a solver bot (deterministic policy + small search over release timing and high/far choices) and a noisy-bot simulator.
Implement dailyCourse(dateString, worldId): try seed#0..#59 until the solver finishes AND the noisy-bot finish rate is between 5% and 60%. Return the course, the par-ghost input log, and noisy death positions.
Tests: 50 random dates all produce a valid course; the par ghost replays to a finish; generation takes < 300 ms on a laptop (report timing).
Also write a small dev script that prints an ASCII overview of a generated course so I can sanity-check it.
```

## Phase 3 — playable game scene
```
Build the Phaser Play scene on top of the shared sim (the sim is the source of truth; Phaser only renders):
- render buildings, hooks, hazards, rope, player as simple shapes for now
- look-ahead camera with velocity lead, smooth vertical follow and speed-based zoom (SPEC §3)
- controls: hold anywhere / Space = auto, left half / ← = high, right half / → = far; show the ◀ ● ▶ markers on reachable hooks
- off-screen arrows for the next 2 hooks; HUD timer, section name, progress bar
- instant restart on death (< 300 ms), first-3-attempts "Hold!" / "Let go!" hints
- run at a fixed sim rate with interpolation for smooth 60fps rendering
Make it work in the expanded post view on mobile portrait and desktop. Tell me exactly how to test it with npm run dev.
```
**After this phase: play 30 runs yourself. Note what feels bad. Fix feel before moving on.**

## Phase 3b — feel tuning (repeat as needed)
```
Here's how it feels after 30 runs: <describe in your words>.
Propose 3 small tuning changes (constants or camera) with a one-line reason each, apply them behind a debug panel (toggle with D key / 3-finger tap) so I can compare live, and keep the old values as a preset.
```

## Phase 4 — worlds + art style
```
Implement the world system (SPEC §6) as data in src/shared/worlds/ and rendering in the client:
start with Neon Night, Monsoon Rooftops and Orbit Yard. Each world: palette, sky gradient, parallax skyline layers, building style, hook object style, rope style, particles, and its physics twist (applied in the shared sim so replays stay deterministic).
Everything drawn in code with Phaser Graphics/generated textures in one consistent flat style — no external images, no AI art.
Add a world-of-the-day function (Mon–Sat rotation). Show me screenshots or tell me how to switch worlds in dev.
```

## Phase 5 — swinger creator (customisation)
```
Implement the character creator from SPEC §7:
- layered swinger drawn in code: body shape, primary/secondary colours (16-colour palette), pattern, face/mask, hair/headwear, rope colour+style, trail, win pose
- 4 original presets (Kite, Mira, Bolt, Fern) + Randomise
- cosmetic only: identical hitbox and physics
- Creator scene with live preview of the swinger swinging on a hook, layer tabs, locked items showing their unlock condition
- look stored as compact JSON; validate against allowed option ids (shared validator used by client and server)
For now save to local state; Phase 6 wires it to the server.
Make sure no option or preset is named after or mimics a famous hero.
```

## Phase 6 — server: daily course, runs, leaderboard, ghosts
```
Implement the Hono server routes and Redis storage from SPEC §11:
GET /api/today, POST /api/run (server re-simulates the input log and records only the server-computed result), GET /api/leaderboard, GET/POST /api/look.
Store ghosts as input logs; return today's #1 and the user's best ghost with their looks.
Update graveyard buckets, attempts, streaks and unlocks on each run (batch where possible).
Wire the client: load today on start, submit each run (non-blocking, never delay the restart), draw ghosts as the players' own swingers with name tags, show rank + gap to #1 on finish.
Check the installed @devvit packages for the exact Redis and context APIs before writing code. Add tests for the replay-verification path, including a tampered log being rejected.
```

## Phase 7 — the daily post, splash and sharing
```
1) Scheduler job that creates a new post every day at 00:00 UTC titled "Hookline · Day N · <World>", plus a moderator menu action to create one manually. Pin yesterday's top 3 as a comment on the old post.
2) Inline splash entry point (SPEC §9.1): tiny animated preview of today's world with the #1 ghost swinging, #1 time, your best + streak, deadliest section, big Play button. It must load fast and look great in the feed.
3) Share button on the finish screen that posts the result comment as the user, only after they tap it.
Verify devvit.json entry points and permissions; check the installed Devvit docs/types for submitCustomPost, scheduler and comment APIs before writing code.
```

## Phase 8 — juice, sound, accessibility, performance
```
Implement the game-feel checklist from SPEC §10: grab/release sounds (Web Audio synth), speed lines, trail scaling, near-miss slow-mo, perfect-release sparkle, death freeze + particles + shake, split-gate deltas.
Add mute toggle (remembered), prefers-reduced-motion support, colour-blind-safe hazard colours, and large readable HUD on small phones.
Profile on a mid-range phone: hold 60fps, keep bundle < 3 MB, first interaction < 2 s. Report numbers before and after.
```

## Phase 9 — polish pass from playtests
```
Here's feedback from N playtesters: <paste notes>.
Rank the issues by impact on the 4 judging criteria (UX, Polish, Reddit-y, Daily Content), fix the top ones, and list what you deliberately left out and why.
Then do a full QA sweep: inline + expanded, iOS + Android + desktop, first-time user (no data), returning user, a user with a long streak, leaderboard with 0 / 1 / 100 entries, network failure on /api/run.
```

## Phase 10 — submission
```
Help me prepare the Devpost submission:
1) Seed the next 7 days of posts in my demo subreddit and run a few real runs so leaderboards and graveyards aren't empty.
2) Draft the Devpost write-up mapped to the judging criteria (Delightful UX, Polish, Reddit-y, Daily Content), highlighting determinism + server replay verification and the solvability-checked generator. No copyrighted names.
3) Write a shot list for a 2–3 minute video (hook in the first 5 seconds).
4) Final checklist against the hackathon rules and Devvit Rules.
```

---

## Prompts for when things go wrong
- **It broke something:** "Stop. Show me the diff of your last change, explain why X broke, and fix it with the smallest change. Run the tests."
- **It's guessing APIs:** "Don't guess. Open the installed @devvit package types and show me the exact signature first."
- **Feels laggy on phone:** "Profile the Play scene. List the top 3 costs per frame and fix the biggest without changing gameplay."
- **Scope creep:** "We're at <date>. Re-check SPEC §12. Is this a must-ship? If not, park it in a TODO section of CLAUDE.md."
