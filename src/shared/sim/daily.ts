import { TWISTS, generateCourse } from './generator.ts';
import { hashString, mulberry32 } from './math.ts';
import { replayCourse } from './replay.ts';
import { wantsGrab, wantsRelease } from './solver.ts';
import { newPlayer, step } from './step.ts';
import type { Choice, Course, InputLog, RunResult, Twist } from './types.ts';
import type { SectionKind } from './features.ts';

/**
 * A "noisy bot" plays like a human of random skill: the solver's policy with a personal
 * release angle, random reaction delays on every grab and release, and occasional
 * high/far picks. Seeded, so the same course always yields the same noisy results.
 */
export const runNoisyBot = (course: Course, botSeed: number): RunResult => {
  const R = mulberry32(botSeed);
  const sloppiness = 2 + R() * 16; // max reaction delay in ticks (~17–150 ms)
  const releaseAngle = 0.75 + (R() - 0.5) * 0.7;
  const p = newPlayer(course);
  let hold = false;
  let choice: Choice = 'auto';
  let pending = -1; // ticks until the next toggle (-1 = none scheduled)
  while (!p.dead && !p.finished) {
    if (pending === -1) {
      const want: boolean = hold ? !wantsRelease(course, p, releaseAngle) : wantsGrab(course, p);
      if (want !== hold) pending = Math.floor(R() * sloppiness);
    }
    if (pending === 0) {
      hold = !hold;
      if (hold) {
        const c = R();
        choice = c < 0.75 ? 'auto' : c < 0.88 ? 'far' : 'high';
      }
      pending = -1;
    } else if (pending > 0) {
      pending--;
    }
    step(course, p, { hold, choice });
  }
  return {
    finished: p.finished,
    ticks: p.tick,
    maxX: p.maxX,
    deathX: p.dead ? p.x : null,
    deathCause: p.dead,
    deathSection: null,
    splitTicks: p.splitTicks,
    stars: p.stars,
    scoreTicks: null,
    paints: p.paints,
    cats: p.cats,
  };
};

export type NoisyStats = { finishRate: number; deaths: number[] };

export const noisyStats = (course: Course, bots = 100): NoisyStats => {
  let finished = 0;
  const deaths: number[] = [];
  for (let i = 0; i < bots; i++) {
    const r = runNoisyBot(course, hashString(`${course.seed}:bot${i}`));
    if (r.finished) finished++;
    else if (r.deathX !== null) deaths.push(Math.round(r.deathX));
  }
  return { finishRate: finished / bots, deaths };
};

export const MIN_FINISH_RATE = 0.05;
export const MAX_FINISH_RATE = 0.6;
const MAX_TRIES = 60;
/** Verified by tests to generate and pass; used only if every daily seed is rejected. */
export const FALLBACK_SEED_KEY = 'hookline-fallback';

export type DailyCourse = {
  course: Course;
  /** solver's input log: the "par ghost" */
  parLog: InputLog;
  parTicks: number;
  /** noisy-bot finish rate and death x positions (seed the graveyard) */
  noisy: NoisyStats;
  /** which seed attempt was accepted (0-based); -1 = fallback */
  attempt: number;
};

/** Each weekday features one obstacle (Monday is plain rooftops). Index = getUTCDay(). */
export const WEEKDAY_FEATURES: readonly SectionKind[] = ['gates', 'rooftops', 'flood', 'gates', 'cranes', 'spikes', 'gusts'];
export const featureFor = (date: string): SectionKind => WEEKDAY_FEATURES[new Date(`${date}T00:00:00Z`).getUTCDay()]!;

/** The rule of the day, from the date alone (same for every world and attempt). */
export const twistFor = (date: string): Twist => TWISTS[hashString(`twist:${date}`) % TWISTS.length]!;

const tryKey = (key: string, worldId: string, twist: Twist, feature?: SectionKind): Omit<DailyCourse, 'attempt'> | null => {
  const gen = generateCourse(hashString(key), worldId, twist, undefined, feature && feature !== 'rooftops' ? { feature, from: 0.3, to: 0.85 } : {});
  if (!gen) return null;
  const check = replayCourse(gen.course, gen.parLog);
  if (!check.finished || check.ticks !== gen.parTicks) return null;
  return { course: gen.course, parLog: gen.parLog, parTicks: gen.parTicks, noisy: noisyStats(gen.course) };
};

/** dailyCourse('2026-11-22', 'neon-night'): same inputs → same course, everywhere. */
export const dailyCourse = (date: string, worldId: string): DailyCourse => {
  const twist = twistFor(date);
  const feature = featureFor(date);
  let closest: DailyCourse | null = null;
  let closestDist = Infinity;
  for (let k = 0; k < MAX_TRIES; k++) {
    const c = tryKey(`${date}|${worldId}#${k}`, worldId, twist, feature);
    if (!c) continue;
    const rate = c.noisy.finishRate;
    if (rate >= MIN_FINISH_RATE && rate <= MAX_FINISH_RATE) return { ...c, attempt: k };
    const dist = rate < MIN_FINISH_RATE ? MIN_FINISH_RATE - rate : rate - MAX_FINISH_RATE;
    if (dist < closestDist) {
      closestDist = dist;
      closest = { ...c, attempt: k };
    }
  }
  if (closest) return closest;
  const fb = tryKey(FALLBACK_SEED_KEY, worldId, 'calm');
  if (!fb) throw new Error('fallback course failed to generate');
  return { ...fb, attempt: -1 };
};
