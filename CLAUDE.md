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
6. **Small, verifiable steps.** After each change: run `npm run test:types`, `npm run lint` and `npm run test:unit`, and tell me how to see the change. Commit at the end of each phase with a clear message.
7. Don't touch secrets; don't add paid services; keep the bundle small (target < 3 MB total).

## Stack (from the official Devvit Phaser template)
- Created with: `npm create devvit@latest --template=phaser` (Node 24 — template requires >=24)
- Phaser (client), Hono (server), Vite, TypeScript, Devvit Web (`devvit.json`)
- Devvit capabilities used: Redis, Scheduler (daily post), `reddit.submitCustomPost`, post entry points (inline splash + expanded game), optionally Realtime.
- Dev loop: `npm run dev` (playtest inside Reddit on a private test subreddit).
- If unsure about a Devvit API, **check the installed `@devvit/*` package types and docs before writing code** — do not guess method names.

## Code layout
```
src/
  shared/            # used by client AND server (tsconfig: tools/tsconfig.shared.json)
    sim/             # deterministic physics, course generator, solver bot, replay verifier
      constants.ts   # all physics constants (ported from the prototype)
      math.ts        # mulberry32, hashString, dsin, dist: the only math the sim may use
      course.ts      # sections + course generator (prototypeCourse until Phase 2)
      step.ts        # newPlayer, step, hookOptions (auto/high/far)
      replay.ts      # InputRecorder, isValidLog, replay/replayCourse
      bot.ts         # prototype bot policy (kept for comparison tests only)
      solver.ts      # solver bot: policy + DFS over hook choice / grab wait / release angle
      generator.ts   # generateCourse(seed, worldId): hooks -> solve -> skyline around the par line
      daily.ts       # noisy bots, twistFor(date), dailyCourse(date, worldId): seed search + difficulty band
      movers.ts      # moving hazards + falling billboards as pure functions of the tick
      level.ts       # community levels: Level format (grid-snapped), parseLevel, levelCourse, starterLevel
      endless.ts     # endless city: Endless (grows zone by zone), runEndless/traceEndless, zones, metres
      *.test.ts      # node:test unit tests (tsconfig: tools/tsconfig.test.json)
    swinger.ts       # character options, presets (Kite/Mira/Bolt/Fern), unlocks, parseLook validator
    worlds/          # world definitions (data only, Phase 4)
  client/            # Phaser game (game.html, expanded) + splash (splash.html, inline feed)
    game.ts          # Phaser config (RESIZE scale, 3 pointers) -> Play scene
    scenes/Play.ts   # the game: sim is the source of truth, Phaser only renders
    scenes/Creator.ts# swinger creator (tabs, live preview, locks, randomise, Draw = 16x16 pixel art)
    scenes/HowTo.ts  # 5 simple how-to cards; shown on first visit and from the start screen
    scenes/Levels.ts # community levels browser (new / hardest / most played) + loader for a level post
    scenes/Builder.ts# level builder: place / move / erase, Test, Publish (name dialog is a DOM overlay)
    game/levelStore.ts # PlayTarget (daily | level | test), builder draft + clear, boot level from postData
    game/extrasDraw.ts  # pickups, movers, wind, billboards, twist labels
    game/swingerDraw.ts # drawSwinger / drawRope / drawTrail / fillPoly (all code-drawn)
    game/theme.ts    # Neon Night palette (moves to shared/worlds in Phase 4)
    game/sfx.ts      # synthesized Web Audio sound effects + speed-based wind; mute saved in localStorage
    game/storage.ts  # localStorage best run / attempts (try/catch; server takes over in Phase 6)
  shared/service/    # game service (today/run/leaderboard/look) + levels.ts (publish/list/run/boards) over a KV interface + MemoryKV; unit-tested
  server/            # Hono: index.ts, routes/api.ts (thin: context.username + service), core/redisKV.ts adapter
```

## Decisions
- Tests use Node's built-in `node:test` (template's `npm run test:unit`), not vitest: no extra dependency.
- Imports inside `src/shared/sim/` use explicit `.ts` extensions so Node can run tests directly; `rewriteRelativeImportExtensions` is on in tools/tsconfig.base.json.
- The sim, solver, generator and daily code may not use `Math.sin/cos/hypot/atan2/pow` (results can differ between V8 and iOS JavaScriptCore). Use `dsin` and `dist` from math.ts; a test enforces this. The solver counts too, because the generator builds the skyline around its path.
- Courses are solvable by construction: the generator solves the hooks-only layout, then places buildings and hazards a per-section clearance away from that par line (`CLEARANCE` in generator.ts). Difficulty = how far players can stray from it. Tuned so ~18% of noisy bots finish on average; deaths ramp up section by section.
- On a roof the player keeps running at least `ROOF_RUN_SPEED` (no soft-locks).
- Server generates `dailyCourse(date, worldId)` once per day (~50 ms) and stores the accepted seed; clients rebuild with `generateCourse(seed, worldId)`.
- `npm run course -- 2026-11-22` prints an ASCII view of a day's course.
- Play scene uses three cameras: sky (main, unzoomed: gradient + parallax), world (zoomed, follows), HUD (screen space). Every new game object must be `ignore`d by the cameras it doesn't belong to.
- Static world (buildings, hazards, gates, street) is baked once per course into 1024-px chunk textures; only hooks, rope, player, ghosts and markers are redrawn per frame.
- Sim runs at fixed 120 Hz with an accumulator; rendering interpolates between the previous and current tick.
- Depth: buildings are drawn with a fake-3D roof + side face (DEPTH_X/DEPTH_Y); collisions still use the front rectangle. Parallax skyline layers are baked once into tiling textures. Foreground power lines + haze live on the HUD camera.
- Daily extras live in the shared sim: stars (−0.5 s each, score = ticks − 60·stars), boost rings, moving hazards (ball/drone/birds/fan), wind zones, falling billboards, and a daily twist (calm, windy, low-gravity, blackout, rush-hour, star-shower) chosen by `twistFor(date)`. Winds/gravity are placed before solving; everything else is placed around the par line and the par run is replayed at the end (anything it hits is removed). Visual surprises (train, searchlights, fireworks) are client-only.
- Levels = the six course sections. The client shows a "LEVEL n" banner on entry and a level map (cleared state, ★ found per level) on the start/death/finish screens.
- On localhost, `?day=YYYY-MM-DD` previews any day's course.
- Day/night: every run goes sunset → dusk → night with progress (sky keyframes in Play.ts `SKY`); blackout days stay night.
- Pixel avatars: `Look.art` is 256 hex digits (0 = transparent, 1–f = PIXEL_PALETTE), `useArt` switches the figure. Validated by parseLook (client + server). It is user-made art, so ghosts of other players' drawings will need a report/hide option once the server shows them.

## Server (Phase 6)
- `permissions.redis: true` in devvit.json is required (Redis is off by default). Changing devvit.json needs a playtest restart.
- Identity = `context.username`; logged-out viewers can play but runs aren't saved.
- POST /api/run re-simulates the input log on the server's course for the server's UTC day; only the server's result is stored. Wrong day → 409, bad log → 400, > 3000 attempts/day → 429.
- Redis keys: best:{day}:{user} (JSON run incl. log), lb:{day} (zset, score = ticks − 60·stars), grave:{day} (100-px buckets), stats:{day}, att:{day}, look:{user}, streak:{user}, bestrank:{user}.
- Client calls fail soft (game works offline); runs are submitted in the background and never delay a restart.
- Other players' pixel drawings can be hidden from the Leaderboard screen ("Hide players' drawings").

## Community levels (Nov 23)
- Play takes `{ target: PlayTarget }`; without data it reuses the last target (so Creator/HowTo/Leaderboard return to the same level). Levels "◀ Daily" resets it.
- Builder tools: hook, moving hook, roof (drag = width), spikes (drag = size), star, boost, ball, drone, fan, birds, erase, new. Tap = place, drag a piece = move, drag empty = scroll, minimap = jump. Drag the finish flag to change length (1000–8000).
- Publish = POST /api/levels {name, level, log}: server replays the log on `levelCourse(level)` and only then calls `reddit.submitCustomPost({ title: name, postData: { levelId, name, creator } })`. Unchanged starter level is refused; 10 publishes per user per day.
- Redis: level:{id}, lvstats:{id} (attempts/players/clears, creator excluded), lvatt:{id}, lvbest:{id}:{user}, lvlb:{id}, levels:new|hard|played (zsets), levels:seq, lvpub:{day}.
- A level post opens straight into its level (game.ts reads `context.postData.levelId`; on localhost `?level=id`). The splash shows the level name and maker.
- Roof hop: pressing on a roof with no hook in reach jumps (ROOF_JUMP_SPEED); keep holding to grab mid-air.

## Endless mode (Nov 23)
- One endless city per UTC day (`endlessSeed(day)`), same for everyone. Score = distance in metres (10 px = 1 m), daily board `elb:{day}` (score = −metres), best `ebest:{day}:{user}`, attempts `eatt:{day}`. Routes: GET /api/endless, POST /api/endless/run (server replays with runEndless), GET /api/endless/leaderboard.
- `Endless` builds 2000-px zones in order: lay out hooks (2 zones ahead) → extend the par line with `solveFrom` (1 zone ahead) → skyline/hazards around it → verify the par replays exactly (removes any piece it hits). Difficulty ramps to zone 7 (`zoneClearance`), then clearance shrinks slowly.
- Par hand-off between zones happens only right after a release that the solver followed with another grab (otherwise it can hand over a doomed long jump). If a zone can't be solved, the unused hooks beyond the last hand-off are laid out again, easier (`relayout`).
- The course object grows in place (arrays only appended; indices stay valid). Anything appended is ≥ 1 zone ahead of the player, so client and server see the same city at every tick. Courses can set `maxTicks` (endless: 15 min).
- Client streams: one heavy job per frame (a zone or a 1024-px chunk); chunks 0–2 stay baked for instant restarts, far ones are destroyed with their textures. Chunks are baked with `bake()` (a WebGL DynamicTexture, not generateTexture's CPU canvas + upload), and endless chunks are baked in a `setTimeout(0)` task right after the frame: inside the game loop a bake stalled 40–60 ms, outside it takes 1–5 ms.
- `daily courses are unchanged` test pins fingerprints of the daily generator output: any change to solver/step that alters dailies fails it.

## Daily post, feed card, reports (Nov 23)
- devvit.json `scheduler.tasks.daily-post` (cron `0 0 * * *`, UTC) → /internal/scheduler/daily-post → `runDailyPost` (shared/service/daily-post.ts). Idempotent via `dailypost:{day}`; `dailypost:latest` = previous post to unpin. Title names the featured section (`featureDay`): "Hookline · Flood Tuesday · Nov 24 · Blackout" (Mondays keep "Hookline · Mon, Nov 23 · Today's twist: …"); the post text, recap and feed card say it too; postData `{kind:'daily', day}`; app comment recaps yesterday; pin is best effort (needs the app to be a mod). Install trigger and the mod menu item call the same function.
- GET /api/splash → feed card chips (#1 today, endless #1, deadliest level, your streak/rank). Max 4 chips; compact CSS under 400 px height.
- Pixel-art reports: POST /api/report-art {username}; one per reporter (`artrep:{target}:{reporter}`), count in hash `artreports`, `artblock:{user}` after ART_REPORT_LIMIT (3) → `looksFor` sends useArt:false. Reporter hides it locally at once (`hookline:hiddenArtists`).
- Client builds without source maps (vite.config.ts); server keeps them for readable logs.

## Sound (Nov 23)
- All sound is synthesized in `game/sfx.ts` (oscillators + filtered noise): no audio files. Audio unlocks on the first pointerdown/keydown/touchend (game.ts). Play derives sounds from state changes around each `step` (`tickSounds`): the sim stays silent and deterministic. Mute button (top right, hidden while running).

## Sharp rendering (Nov 24)
- Phaser 4 has no `resolution`: game.ts creates the canvas at RES × the CSS size (RES = devicePixelRatio capped at 2, game/view.ts) with Scale.NONE + zoom 1/RES, and resizes it to the container. Scenes work in CSS pixels: use `vw(this)`/`vh(this)` (never `this.scale.width` for layout), `uiCamera(cam)` for screen-space cameras, `lp(pointer)` in input handlers. Camera sizes/viewports and Play's world zoom (`zoom * RES`) are in canvas pixels. Baked chunk/layer textures are still 1×.

## Engagement features (Nov 24)
- Share: POST /api/share {kind, levels?, note?} → shared/service/share.ts writes the card from verified data (best, medal, rank, streak; level row only from 🟩🟨🟥⬛); 5/day. See "Score comments" below for where it goes.
- Medals (shared/medals.ts): gold ≤ par + 1 s, silver ≤ par + 4 s, bronze = finish.
- Flow/near-miss are client-only (Play): flow = grabs without a roof (melody follows it); near miss = within 7 px of spikes/walls/movers → CLOSE! pop. No slow-mo (removed Dec 4: it felt rigged).
- Skies (client/game/skies.ts): personal, cosmetic; chunk/layer texture keys include the sky id. Unlocks from local progress (goldDays, starDays, bestEndless via recordAchievement).
- Today also returns `rival` (player just above you / slowest finisher) and `live` (distinct users in per-minute `live:{minute}` hashes, 5 min expiry; KV has `expire`).
- Client prunes per-day localStorage records older than 10 days; Play restarts into the new day after midnight UTC (between runs only).

## Roadmap decisions (Nov 22)
- Modes: daily 6-level course (main, fastest score), community levels (Yash's idea), endless (last, if time).
- Community levels: build → clear it yourself (server replays your clear) → publish as its own Reddit post; the post title is the level name. Two boards: fastest on the daily, and "hardest level" = lowest clear rate (min 20 attempts from 5+ players, creator's runs excluded).
- Order: server + daily leaderboard (Phase 6) → community levels → daily post/splash (Phase 7) → endless → polish.
- Swinger art is drawn at FIGURE_SCALE (1.25x) around the hitbox centre: cosmetic only. (Tried 1.0 on Dec 4: the user said it made the game feel too easy; back to 1.25.)
- Unlock progress is local for now (finishes, deaths, days played); `bestRank` comes from the server in Phase 6.
- Controls: left 28% of the screen = high hook, right 28% = far hook, middle (or Space/↑) = auto. Keys: ←/A high, →/D far. The choice is latched when you press.
- Local preview without Reddit: `npm run build`, then `python3 -m http.server 5174 --directory dist/client` and open http://localhost:5174/game.html. On localhost the game is exposed as `window.__hookline` for debugging.
- Input logs store changes only: `{ t: tick, hold, choice }`, applied on tick `t`.

## Definition of done for any feature
Works on mobile + desktop, no console errors, deterministic sim tests pass, and it makes the game feel better within the first 10 seconds of play.

## Powers and coins (Nov 25)
- Powers (shared/sim/powers.ts): jump (roof hop ×JUMP_MULT + forward push), dash (fresh press in mid-air with no hook grabbed; charges refill on landing), shield (survive a death: bounce up, SHIELD_TICKS of safety, pops you onto a roof if inside a building), rope (grab range ×ROPE_MULT). Three levels each. `newPlayer(course, power)`; `power: null` behaves exactly as before (daily fingerprints unchanged). replayCourse/trace/runEndless/traceEndless take the power.
- Powers only in Endless and community levels; the daily course is always power-free. Level publishing (creator clear) is power-free too.
- Wallet (shared/wallet.ts rules, shared/service/wallet.ts KV): `wallet:{user}` {coins, powers{id: level}, equipped}; START_COINS 150, prices 100/200/400. Coins are paid only for server-replayed runs via `payout` and `earn:{day}:{user}` (pays each achievement once a day). Routes: GET /api/wallet, POST /api/wallet/buy {id}, POST /api/wallet/equip {id|null}. Endless/level runs send `power`; the server rejects powers you don't own (`ownedPower`). Bests and ghosts store their power so paths replay correctly.
- Client: game/wallet.ts (server wallet, local fallback when there is no server), scenes/Powers.ts (shop), Play shows the carried power chip, shield bubble, dash/save effects, "+N 🪙" after a verified run.
- Play has a Daily / Endless / Levels switch above the dock between runs (`modeTabs`), so you always see which mode you're in.

## Swinger look (Nov 25)
- Bodies: round, tall, small, robot, caped, blob (geometry in swingerDraw `GEO`). Faces: round-eyes, open-face, grin, sharp-eyes, sleepy-eyes, cyclops, shades, mask, visor, helmet. Skin applies to every face except helmet (head in suit colour). `drawHead` draws close-ups for the creator tiles.
- Creator: tabs in an even 5-column grid, tile grids stretch to fill the row, big standing portrait + swinging preview.

## Weekly boss: removed (Nov 26)
- The user removed the boss mode (too much going on). `BOSS_CLEARANCE` in generator.ts stays: the hardest mode levels use it. Old `wbest/wlb/watt/wstats` Redis keys are unused.

## Sections and modes (Nov 25, from the v2 plan)
- New sim obstacles (shared/sim/features.ts + step.ts): colour hooks (`hook.color` 0–2) set `p.color`; gates (`course.gates`, GATE_W) kill unless your colour matches (colours always paired with shapes ● ▲ ■ in the client); floods (`course.floods`) rise `rise` px/s once you pass x0 (`p.floodTicks`, `floodLevel`); pickups `paint` (Skywriter dots) and `cat` (Flood) only count (`p.paints`, `p.cats`, in RunResult). Death causes `gate`, `drowned`.
- Placement is always around the par line: gates take the par's colour where it crosses (steady for 40 ticks), flood speed keeps the par 46 px above water (waves of ~900 px), cats sit on the par line, Skywriter shapes are placed where the par paints the most dots.
- `SectionKind` = rooftops | spikes | cranes | gates | gusts | flood (SECTION_INFO names). `generateCourse(..., opts: GenOptions)` takes `feature`, `from/to`, `end`, `stars`, `cats`, `shape`, `drops`.
- Endless zones are sections (`zoneKind(k)`): Rooftops, Spike Alley, Rooftops, Crane Yard, Colour Gates, Spike Alley, Gusty Heights, Flood Run, then random (no repeats). Gust winds are laid out before solving; gates/floods after. Mover and flood checks use the whole solved par line (fixes broken cities).
- Daily features one section per weekday (`featureFor(date)`: Sun gates, Mon rooftops, Tue flood, Wed gates, Thu cranes, Fri spikes, Sat gusts), shown as "FLOOD TUESDAY".
- Modes (shared/sim/modes.ts): Flood, Spike Alley, Colour Rush, Moon Swing (low-gravity twist), Crane Chaos, Gusty Heights, Lights Out (blackout twist) × 12 levels (Skywriter was dropped Nov 25: the user didn't like it; paint pickups/shapes stay in the sim, unused) (`modeLevel(mode, i)`, seeded, noisy-bot band tightening with i). Stars: 1 finish, 2/3 at `two`/`three` (dots, cats, or ticks) computed from the par run, so ★★★ is always possible. Daily medals give stars too (🥉1 🥈2 🥇3). Packs unlock at 0/3/6/10/14/18/22 stars (low so judges can reach them); level n needs a star on n-1. Powers allowed in modes.
- Server (shared/service/modes.ts): `stars:{user}` hash (`m:{mode}:{i}`, `d:{day}`), `mbest:{mode}:{i}:{user}`, `mlb:{mode}:{i}`, `matt:...`. GET /api/stars, POST /api/modes/run {mode, index, log, power}, GET /api/modes/leaderboard?mode&index. +5 coins per new star. KV gained `hSet`.
- Client: scenes/Modes.ts (packs → 12-level grid), game/stars.ts (local + server stars), Play target `{kind:'mode'}` with goal banner, live ✎/🐱 counter, ★ result. After a clear, a stars panel shows the stars (popping in one by one), which goals you hit (✓/✗) and your run, with ↻ Redo and Next ▶ (Done on level 12 → back to the pack); the dock is hidden while it shows. Mode switch: Daily, Endless, Modes, Levels.

## Feel (Nov 25)
- `buzz()` in sfx.ts: short vibration on crash, star, cat, shield save, new best (Android; off when muted or reduced motion). Menu scenes fade in (160 ms); Play doesn't (instant restarts).

## Fair boards, watch, release feedback (Nov 25)
- Boards that allow powers (modes, endless, community levels) come in two: fair (power-free runs only, default; ghosts and `rank` come from it) and open ("with powers", any run). Keys: `mlbf/mbestf`, `elbf/ebestf`, `lvlbf/lvbestf` (fair) next to the old open keys. `recordBest` in service.ts writes both. Run responses carry `ranked` (false = power run) and `openRank`. The daily board is power-free already.
- GET /api/watch?kind&user[&open&mode&index&id] (shared/service/watch.ts) returns the stored run behind a board row. Leaderboard: tap a row → Play `{ watch }` plays the log back (nothing recorded or submitted); tap to stop.
- Release feedback (client only): rope angle past vertical at let-go → PERFECT (0.62–0.92 rad; par runs release at ~0.76) / GOOD / EARLY / LATE, PERFECT ×n streak with a soft sound.

## Ghost challenges and streak rewards (Nov 26)
- Sharing a daily result (POST /api/share kind daily) also registers a ghost challenge: `chal:{day}` zset (member = user, score = −time, newest first). The comment ends with "tap 👻 Race and pick u/name". Today returns `challenges` (newest 6, each with the challenger's current best log).
- Play (daily): a "👻 Race a challenger" chip (top left, between runs) cycles through challengers; the chosen ghost is tagged 👻 and the finish screen says whether you beat them.
- Skies: Aurora at a 3-day play streak, Ember Week at 7. (The play-streak coin milestones were replaced by the daily rewards calendar below.)

## Simpler screens, daily rewards, mode demos (Nov 26)
- Feedback (user + Yash): too much going on, too much text. The start screen now shows only the twist chip, one server line (#1 today · your rank), and HOLD ANYWHERE (its subtitle only for the first 5 attempts). The level map shows after a run, not before. Twist blurbs are hidden for daily/endless. The finish message is medal + new best + rank + tap.
- Bottom: mode switch Daily / Endless / Modes / Levels; dock = ✦ Swinger · 🎁 Rewards (red dot when today's reward is waiting) · ♛ Ranks. In a mode: ◀ Pack · ↻ Retry · ♛ Ranks. "How to" moved to a "?" button next to mute (in a mode it replays the demo). Powers open from the Rewards page or the power chip.
- Daily rewards (shared/rewards.ts rules, shared/service/rewards.ts, scenes/Rewards.ts, game/rewards.ts): 7-day calendar DAILY_REWARDS [20,30,40,50,60,80,150]; collect once per UTC day; missing a day starts at day 1 again; after day 7 it loops. Redis `login:{user}` {last, count}. GET /api/rewards, POST /api/rewards/claim. Offline: same rules on localStorage.
- Mode demos: `MODE_HOW[mode]` {how, die, deaths}. `demoCrashLog(level)` finds a slip of the par run's timing that crashes by one of the mode's own causes after 30% of the level (test-enforced for every pack). Play plays "▶ HOW TO PLAY" (par run) then "✕ HOW YOU CRASH" with captions, at 1.25× speed, via the watch playback; tap skips. It plays automatically the first time you open a pack (`hookline:demoSeen`) and again from "?".

## Score comments, ghosts toggle, phone performance (Dec 1)
- Devvit app review (score comments rule): a shared card is posted **as the user** (runAs USER, never the app; no app fallback), only after tapping Share, as a **reply to the app's one stickied results comment** on the post. A message typed in the share box (game/shareDialog.ts, ≤ 280 chars, `cleanNote`) goes in the same reply, above the card: never top-level (Reddit, Dec 7: top-level score comments block publishing). The daily post's recap comment is stickied (`distinguish(true)`) and is that results comment; other posts get one made on first share. Redis `sharethread:{postId}` = its comment id; if replying fails (removed), a new one is made once.
- Don't run `npm run launch` (it publishes / submits for review) before the hackathon ends: upload with `npm run deploy` only. The app stays private for judging.
- 👻 button (top right, between runs, every mode but practice/test): hides all ghosts (par, your best, other players, tags); only a challenger you picked stays. Saved in `hookline:ghostsOff`.
- Adaptive render scale: `RES` in game/view.ts is a live `let`. During runs Play watches frame times; two 120-frame stretches averaging > 18.5 ms (under ~54 fps) → after the run, `lowerRes()` (2 → 1.5 → 1.25 → 1, saved in `hookline:res`) and the canvas/cameras are resized in place. Canvas sizes are rounded.
- Endless: between runs the city is built up to `IDLE_ZONES` (12 zones ≈ 2.4 km) ahead, one zone per frame in a task after the frame, so long runs don't hitch while a zone is solved (~12 ms on a laptop, ~60 ms on a phone).

## Fixes from playtest (Dec 4)
- Sharing needs `permissions.reddit.asUser: ["SUBMIT_COMMENT"]` in devvit.json (runAs USER failed with "UserActions plugin is not enabled" without it). A failed share doesn't count toward the 5/day and only makes a new results comment if the old one is gone (`ShareOps.gone`); Reddit rate limits → 429 "wait a few seconds".
- Runs are submitted even if /api/today hasn't loaded yet (only skipped when the server says you're logged out). A daily finish or endless run the server didn't confirm is kept in `hookline:pendingRuns` (game/pending.ts, best per kind, today only, ≤ 6 tries) and resent after the next confirmed run or today/endless load.
- After a run: a result card (result, ≤ 2 lines, Share when allowed) with ⌂ Home (→ start screen with modes + dock) and ↻ Retry (→ ready). No level map, dock, mode switch or top buttons on it; taps elsewhere do nothing (keys still retry, the practice run keeps tap-to-retry).
- Roof hops need a fresh press on the roof or ≤ HOP_BUFFER (24 ticks since Dec 4) before landing (`p.pressTick`, `p.lastHold` in step.ts). Since Dec 4 a roof tap always hops, even with a hook in reach (no grab on the hop tick; keep holding to grab on the way up). Holding from earlier never hops. Daily fingerprints are unchanged.
- Input: a press during a slow frame is latched (`tapLatch`) so it counts as at least one tick of hold.

## Powers, ⚙ menu, fairness (Dec 4, second playtest)
- Powers felt broken: Air Dash and Super Jump only fired with no hook in reach, which almost never happens. Now (step.ts): Air Dash = a fresh press in mid-air within DASH_WINDOW (30 ticks) of letting go, or with nothing to grab; the press is spent (`p.noGrab` until release); charges also come back one per DASH_RECHARGE (360 ticks) in the air. Super Jump = a bigger roof hop (every roof tap hops for everyone now). New PlayerState fields `releaseTick`, `noGrab`, `cool`. Power-free runs are unchanged (daily fingerprints pass); old stored dash/jump endless/level runs may replay differently.
- The power chip says how to use it between runs (`POWER_HOW`: "let go + tap fast", "tap on a roof").
- Top of the screen: one ⚙ button (game/settingsMenu.ts, DOM overlay) with Ghosts / Sound / How to play replaces the 👻 ? 🔊 buttons. No attempt count; the daily start screen hides the level label (the twist chip says it). Ghosts off hides every ghost, the challenger too; picking a challenger turns ghosts back on.
- Practice run shows once per player: `hookline:practice:v1` locally plus `tutorial:{user}` in Redis (POST /api/tutorial from markHowToSeen); today's `me.tutorialDone` (tutorial key or any streak) skips it on a new device/webview. "?" next to ⚙ starts the practice run (in a mode: the demo); the ⚙ menu keeps Ghosts, Sound and the How-to cards.

## Past boards, midnight runs, share timing (Dec 7)
- Boards are per UTC day (reset 00:00 UTC = 5:30 am IST): nothing was lost, the Ranks screen just couldn't show earlier days. GET /api/leaderboard and /api/endless/leaderboard take `?day=` (`boardDay`: last BOARD_DAYS_BACK = 7 days, else today). Ranks (daily/endless) has ◀ ▶ to step back; past days say "Final results", can't be watched (other course); today shows the reset time in local time.
- `runDay`: a daily/endless run for yesterday still counts if it arrives ≤ DAY_GRACE_MS (20 min) after midnight UTC (it used to be rejected as stale day).
- Share waits for the run being saved (`Play.saving`) and flushes pending runs first; if the server still says "finish the course first"/"no endless run", it retries once after 1.5 s. (Tapping Share right after a finish used to fail because the run hadn't reached the server.)

## Reddit's hackathon tips applied (Dec 7)
- Devvit Journeys (needed for Reddit's Games tab completions/streaks): `permissions.journeys: true`; `@devvit/analytics@0.15.4` (match the other @devvit versions). Server: Reddit's own Express `createTelemetryRouter()` serves /api/telemetry/* behind Hono (raw Node req/res via `c.env`, `RESPONSE_ALREADY_SENT`), so the client gets the exact responses incl. the Games-tab progress signal. Client: game/journey.ts (fail-soft, serialized, skipped on localhost): appReady on Play create; journey starts at a run's first let-go (committed action, not touch-down/load); progress per daily/mode/level section; end on run end (finish: time in 1/100 s, win; crash: % of course; endless: metres, win = new best). Not for the practice run or builder tests. Events are dropped until Reddit allowlists the app in review.
- Load time: client 1.6 MB (game.js ≈ 410 KB gzipped).
- Judges use the private test subreddit; the app can't be updated during judging, so the last deploy must land before Dec 8, 6 pm PT.
