# Hookline: Devpost submission draft

> Submitted on Devpost (Nov 29): https://devpost.com/software/hookline-lqfyzh

**Tagline:** Hold to grab. Let go to fly. A new swinging course across the city every day, the same for everyone on Reddit.

**Links**
- Play: https://www.reddit.com/r/Hookline/comments/1y7qeck/hookline_gusty_saturday_nov_28_rush_hour/ (r/Hookline, public)
- Video: https://www.youtube.com/shorts/d-75zXsJkXI (script: VIDEO.md)
- App listing: https://developers.reddit.com/apps/hookingline
- Code: https://github.com/shambhvi2006/hookline

---

## Inspiration

We wanted a game you understand in one second and keep playing for weeks. One button, one rope, one city skyline. The Reddit part came from a simple idea: if everyone swings through exactly the same course today, then every comment, every ghost and every death means something to everyone else in the thread.

## What it does

**Hookline** is a one-button swinging game played inside a Reddit post.

- **Hold to grab, let go to fly.** Your swinger grapples the nearest hook drone, swings, and flies when you release. Tap the left or right edge to choose a *high* or *far* hook instead. Land on rooftops, then tap to hop back up. Touching a wall, spikes or the street ends the run, and a tap restarts in under 300 ms.
- **A new course every day, the same for everyone.** Six levels from *Warm-up* to *The Gauntlet*, generated from the date. Each day also has a **twist**: wind storm, low gravity, blackout, rush hour, star shower or calm night. Stars take half a second off your time, and boost rings fling you forward. Wrecking balls, drones, bird flocks, fans and falling billboards get in the way.
- **Race the subreddit.** You race your own best ghost, the par ghost, and the ghosts of today's top two players. Split gates tell you whether you're ahead. A **graveyard** heat map on the progress bar shows where everyone died today.
- **Ghost challenges.** Sharing your result in the comments also turns your run into a challenge: anyone can tap **👻 Race**, pick you, and race your ghost. The finish screen tells them whether they beat you.
- **Watch any run.** Tap a player on any leaderboard and their exact run plays back on the same course, so you can see the line the best swingers take.
- **Skill you can feel.** Every release is rated PERFECT, GOOD, EARLY or LATE from the rope angle, with a chime and a streak count for perfect ones. It never changes the physics, it just teaches the timing that separates good players.
- **Endless mode.** One endless city per day, the same for everyone. It is built zone by zone as you swing and gets meaner the further you go. The daily board ranks distance. A flag marks your best, and fireworks go off when you pass it.
- **Community levels.** Build a level from hooks, rooftops, spikes, stars, boosts and hazards. To publish it you have to clear it yourself, and the server re-plays your clear before accepting it. Each level becomes **its own Reddit post** titled with its name. Every level has a fastest board, and there's a **Hardest level** board ranked by the lowest clear rate (at least 20 runs from 5+ players, creator's runs excluded).
- **A daily post that runs itself.** At midnight UTC the app posts the new course with the date and twist. It comments with yesterday's podium, the endless #1, the deadliest level and the player count, and pins the new post. The feed card shows today's #1, the endless leader, the deadliest level and your streak.
- **Share your result.** One tap posts a Wordle-style card in the comments: a row of level emoji, your time and medal, your rank and streak. The server writes it from your verified best, so nobody can fake one.
- **Daily rewards.** A 7-day calendar of free coins for coming back (day 7 is a chest of 150); miss a day and it starts over. Play streaks also unlock new skies.
- **Feel the flow.** Chain grabs without touching a roof and a FLOW counter climbs, the rope glows and the music builds: every grab plays the next note of a melody. Skim past spikes and you get a "CLOSE!" and a split second of slow motion.
- **Medals, rivals and a live crowd.** Bronze, silver and gold targets every day, a rival ghost (the player just above you), and a live "N swinging now" count.
- **A city of named sections.** Endless is built from obstacle sections (Rooftops, Spike Alley, Crane Yard, Colour Gates, Gusty Heights, Flood Run) that arrive as you go further, and each weekday's daily features one: Flood Tuesday, Colour Wednesday, Crane Thursday. Colour gates only let you through if you grabbed a hook of the same colour (every colour also has its own shape, so it never relies on colour alone); floods rise behind you.
- **Modes.** Seven packs of 12 levels, each built around one obstacle or rule: **Flood** (outrun the rising water, rescue stranded cats), **Spike Alley**, **Colour Rush** (match every gate), **Moon Swing** (low gravity), **Crane Chaos** (every hook moves), **Gusty Heights** (wind) and **Lights Out** (only the hooks glow). The first time you open a pack, the game shows you how it works: a clean run, then the exact way that mode makes you crash. 1–3 stars per level; clear one and a tap takes you straight to the next. Stars from levels and daily medals unlock the next pack.
- **Coins and powers.** Everyone starts with enough coins for one power, and playing earns more: your first run of the day, finishing, medals, stars, Endless distance and clearing community levels. Super Jump, Air Dash, Shield and Long Rope each have three levels. You can own them all but carry only one per run. Powers work in Endless and community levels to help you swing further and faster. The daily race stays power-free. On every board where powers are allowed there are two lists: **Fair** (runs without powers, the default) and **With powers**, so coins help you progress but the best swinger always tops the board. Powers live inside the deterministic simulation, so the server replays power runs too and checks that you own the power.
- **A swinger that is yours.** Six body shapes (round, tall, small, robot, caped, blob), ten faces, skin tones, eight patterns, headwear, ropes and trails, or draw your own 16×16 pixel character.
- **Earn new skies.** Aurora, Rainy Neon, Dawn, Snowfall, Retro Grid and Ember Week recolour the whole city. You earn them with streaks, finishes, a gold medal, finding every star, or 1 km in Endless.
- **Your look everywhere.** Your swinger follows you onto every board and ghost. Any player can hide or report other players' drawings.

## How we built it

- **Devvit Web** (inline splash + expanded game entry points, Redis, Scheduler, `submitCustomPost`, app comments), **Phaser** for rendering, **Hono** for the server, **TypeScript** end to end.
- **A deterministic simulation shared by client and server.**
  - The game runs on a fixed 1/120 s timestep with a seeded RNG.
  - It never uses `Math.sin`/`cos`/`atan2`/`hypot`, because their results can differ between V8 and iOS JavaScriptCore. We wrote an exact sine from IEEE-safe operations instead, and a unit test enforces the rule.
  - The client only sends its **input log**. The server re-plays it on its own copy of the course and stores only the result it computed itself, so leaderboards can't be faked by editing a time.
- **Generated courses are solvable by construction.**
  - The generator lays out hooks, then a solver bot (a depth-first search over hook choice, grab timing and release angle) finds a path through them. That path is the *par line*.
  - Buildings, spikes and hazards are placed a set clearance away from the par line, and moving hazards are phase-timed so the par run slips past them. The par run is then replayed against the finished course to prove it still works.
  - Difficulty is how far you can stray from that line. We tuned it with noisy bots of random skill: about 18% of them finish an average day.
- **The endless city uses the same idea, streamed.**
  - The solver resumes from any state and extends the par line one zone ahead of the buildings.
  - It hands over to the next zone only right after a release that it followed with another grab, so a zone never starts from a doomed jump. If a stretch can't be solved, the unused hooks are laid out again, easier.
  - Nothing near the player ever changes, so the server rebuilds the identical city to verify a run.
- **Built for phones.** One thumb, touch targets of 44 px or more, portrait first. Static world art is baked into 1024-px chunk textures, and endless streams and frees them one per frame. The client bundle is 1.5 MB (382 KB gzipped).
- **Sound is synthesized in code too.** Web Audio oscillators and filtered noise make the rope's "thwip", the landing thud, star chimes, the crash, the finish chord, and rushing air that rises with your speed. There are no audio files.
- **All art is drawn in code.** The skyline, neon windows, hook drones, hazards and every swinger are drawn with Phaser Graphics. There are no image files and no AI-generated art.

## Challenges we ran into

- **Determinism across devices.** Float trigonometry isn't guaranteed to match across JavaScript engines, so we kept it out of the simulation and wrote our own exact sine. A test pins fingerprints of generated courses, so any change that would alter a past day's course fails the build.
- **Endless without backtracking.** Our first endless generator often got stuck where one zone handed off to the next: within its look-ahead the solver happily "finished" with one long jump into nothing. Requiring a release followed by a real grab at the hand-off, plus the easier re-layout fallback, took 30 test cities from frequent dead ends to none.
- **Fair hazards.** A wrecking ball on a long chain can reach the par line seconds away from where it hangs. Checking hazards against every moment the par line is within reach (not a fixed time window) fixed rare unfair deaths.

## Accomplishments we're proud of

- Every course and every endless zone is **provably beatable**, and every score is **verified by the server**.
- A complete daily loop that runs with nobody tending it: post, recap, pin, feed card, streaks.
- Community levels that are guaranteed clearable, since you can't publish what you can't beat.

## What we learned

The strongest daily-game hook is *shared context*. The same course for everyone turns a leaderboard into a conversation. And determinism is a feature you design for from the first line, not something you bolt on.

## What's next for Hookline

- More worlds (themes for the city).
- Music.
- Weekly events (a Sunday marathon course).

---

## How Hookline fits the judging criteria

**Delightful UX**
- One button, playable within a second. First-time players get a 30-second practice run where the game pauses at the right moment and says HOLD! or LET GO! until they do it.
- Instant restarts and a camera that always shows the next hook.
- PERFECT / GOOD / EARLY / LATE feedback on every release, and a tap after a cleared level goes straight to the next.
- Hint arrows for off-screen hooks, plus "Hold!", "Let go!" and "Tap to hop!" tips on your first runs.

**Polish**
- Sunset-to-night sky over each run, parallax skyline, fake-3D rooftops, foreground power lines.
- Level banners, a level map and stars. Surprise moments: a passing train, searchlights, fireworks.
- Everything is code-drawn in one flat neon style, and rendered at the phone's full pixel density.
- Six earnable skies, flow and near-miss feedback, and a melody that builds as you swing.

**Reddit-y**
- The same course for everyone, ghosts of other players, and a graveyard of where people died.
- An automatic daily post with an app recap comment, and community levels published as their own posts.
- Wordle-style share cards in the comments, a rival ghost, and a live player count.
- A "Hardest level" board, players' own pixel art, and a feed card with today's leaders and your streak.
- Ghost challenges from the comments, and any leaderboard run can be watched.
- Fair boards: skill, not purchases, decides who's on top.

**Daily content**
- A new generated course and twist every day, and a new endless city every day.
- New community levels every day, a daily rewards calendar, streaks, daily medals and a daily recap.
