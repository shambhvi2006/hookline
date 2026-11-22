# Hookline (working title) — project context for Claude Code

## What we are building
A daily one-button swinging game for Reddit's **Game of the Day Hackathon 2026** (Devpost).
Players swing between hooks across an auto-generated city/world, avoid buildings and hazards, and race to the finish.
Same course for everyone each day, ghosts to race, a daily leaderboard, and a community "graveyard" of where people died.

- Submission deadline: **Dec 8, 2026, 6:00 pm PST** (Dec 9, 7:30 am IST). Aim to be feature-complete by Dec 5 and polish after.
- Judging (equal weight): **Delightful UX, Polish, Reddit-y (community + distinct identity), Daily Content.** Tie-break = UX.
- Judges penalise: clones of famous games, obvious AI-generated art, games *about* Reddit, trivia, simple platformers.
- Full design: see `SPEC.md`. Phase-by-phase work plan: see `PROMPTS.md`.
- A working single-file prototype with tuned swing physics lives in `reference/swing-prototype.html` and `reference/prototype-core.js`. **Port its feel; don't reinvent it.**

## Hard rules
1. **No copyrighted characters, names, logos or look-alikes.** No Spider-Man, Gwen Stacy, Miles, Marvel, DC, Nintendo, etc. — not in code, assets, names, comments, or the Devpost write-up. All characters and worlds are original (see SPEC.md).
2. **Determinism.** The simulation in `src/shared/sim/` must be fully deterministic: fixed timestep (1/120 s), seeded RNG (mulberry32), no `Math.random()`, no `Date.now()`, no frame-rate dependence. The server re-runs submitted runs with the same code to verify scores.
3. **Instant restart.** Death → playable again in under 300 ms. Never add a loading screen between attempts.
4. **Mobile first.** Most Reddit users are on phones. Touch targets ≥ 44 px, works in portrait, 60 fps on a mid-range Android. Test inline (feed) and expanded views.
5. **Art is drawn in code** (Phaser Graphics / generated textures) in one consistent flat style, or hand-made sprites. No AI-generated images.
6. **Small, verifiable steps.** After each change: run `npm run type-check` (or the template's equivalent), run tests, and tell me how to see the change. Commit at the end of each phase with a clear message.
7. Don't touch secrets; don't add paid services; keep the bundle small (target < 3 MB total).

## Stack (from the official Devvit Phaser template)
- Created with: `npm create devvit@latest --template=phaser` (Node 24 — template requires >=24)
- Phaser (client), Hono (server), Vite, TypeScript, Devvit Web (`devvit.json`)
- Devvit capabilities used: Redis, Scheduler (daily post), `reddit.submitCustomPost`, post entry points (inline splash + expanded game), optionally Realtime.
- Dev loop: `npm run dev` (playtest inside Reddit on a private test subreddit).
- If unsure about a Devvit API, **check the installed `@devvit/*` package types and docs before writing code** — do not guess method names.

## Code layout (target)
```
src/
  shared/          # used by client AND server
    sim/           # deterministic physics, course generator, solver bot, replay verifier
    worlds/        # world + character definitions (data only)
    types.ts
  client/
    splash/        # inline feed card
    game/          # Phaser scenes: Boot, Menu, Play, Results, Characters
  server/          # Hono routes, Redis access, scheduler jobs
tests/             # vitest: sim determinism, generator solvability, replay verification
```

## Definition of done for any feature
Works on mobile + desktop, no console errors, deterministic sim tests pass, and it makes the game feel better within the first 10 seconds of play.
