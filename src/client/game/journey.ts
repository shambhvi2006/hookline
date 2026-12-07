// Devvit Journeys (Reddit's game telemetry): what lets Reddit show completions and streaks in
// its Games tab. One journey per run: it starts when the player first lets go (a committed
// action, per Reddit's guidelines: never on touch-down or on load), reports each new level,
// and ends when the run ends. Everything fails soft: the game never waits on it, and outside
// Reddit (or before Reddit allowlists the app) the events are simply dropped.

import { telemetry } from '@devvit/analytics/client/reddit';

const inReddit = (): boolean => !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

// calls go one after another, so a level report never races ahead of its journey's start
let chain: Promise<unknown> = Promise.resolve();
const soft = (f: () => Promise<unknown>): void => {
  if (!inReddit()) return;
  chain = chain.then(f).catch(() => undefined); // telemetry must never break the game
};

let readySent = false;
let active = false;

/** The game is loaded and interactive (once per page). */
export const journeyAppReady = (): void => {
  if (readySent) return;
  readySent = true;
  soft(() => telemetry.appReady());
};

/** The player committed to a run (first let-go). Safe to call every tick: starts once. */
export const journeyStart = (): void => {
  if (active) return;
  active = true;
  soft(() => telemetry.startJourney());
};

/** Reached a new level / zone: `progress` 0–1, `action` a short fixed label (no personal data). */
export const journeyProgress = (progress: number, action: string): void => {
  if (!active) return;
  soft(() => telemetry.progress({ progress: Math.max(0, Math.min(1, progress)), action }));
};

/** The run is over. `score`: finish time in 1/100 s, % of the course on a crash, metres in Endless. */
export const journeyEnd = (complete: boolean, win: boolean, score: number): void => {
  if (!active) return;
  active = false;
  soft(() => telemetry.endJourney({ complete, game: { win, score: Math.max(0, Math.round(score)) } }));
};
