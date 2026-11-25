// Weekly boss course: one hard course from Monday 00:00 UTC to the next Monday, the same
// for everyone, with its own board. Tighter clearances than any daily and always a twist.
// No powers: like the daily, it's an equal race.

import { BOSS_CLEARANCE, TWISTS, generateCourse } from './generator.ts';
import { FALLBACK_SEED_KEY, noisyStats } from './daily.ts';
import type { DailyCourse } from './daily.ts';
import { hashString } from './math.ts';
import { replayCourse } from './replay.ts';
import type { Twist } from './types.ts';
import type { SectionKind } from './features.ts';

export const BOSS_NAMES = ['The Iron Mile', 'Neon Gauntlet', 'Spire Run', 'The Long Night', 'Static Storm', 'Glass Canyon', 'The Last Train', 'Skyline Crusher'] as const;
const DAY_MS = 86_400_000;

/** The Monday (UTC) that starts the week containing `day` (YYYY-MM-DD). This is the week's id. */
export const weekOf = (day: string): string => {
  const t = Date.parse(`${day}T00:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // 0 = Monday
  return new Date(t - dow * DAY_MS).toISOString().slice(0, 10);
};

/** Milliseconds from `now` to the end of its boss week. */
export const weekEndsIn = (now: Date): number => Date.parse(`${weekOf(now.toISOString().slice(0, 10))}T00:00:00Z`) + 7 * DAY_MS - now.getTime();

export const bossName = (week: string): string => BOSS_NAMES[hashString(`boss:${week}`) % BOSS_NAMES.length]!;
/** Always one of the real twists (never calm). */
export const bossTwist = (week: string): Twist => {
  const pool = TWISTS.filter((t) => t !== 'calm');
  return pool[hashString(`bosstwist:${week}`) % pool.length]!;
};

/** Each boss is built around one obstacle (never plain rooftops). */
export const bossFeature = (week: string): SectionKind => {
  const pool: readonly SectionKind[] = ['spikes', 'cranes', 'gates', 'gusts', 'flood'];
  return pool[hashString(`bossfeat:${week}`) % pool.length]!;
};

/** Noisy-bot finish rate we accept for a boss: hard, but people do finish. */
export const BOSS_MIN_RATE = 0.02;
export const BOSS_MAX_RATE = 0.3;
const TRIES = 40;

/** weeklyCourse('2026-11-23', 'neon-night'): same week → same course, everywhere. */
export const weeklyCourse = (week: string, worldId: string): DailyCourse => {
  const twist = bossTwist(week);
  let closest: DailyCourse | null = null;
  let closestDist = Infinity;
  for (let k = 0; k < TRIES; k++) {
    const gen = generateCourse(hashString(`boss|${week}|${worldId}#${k}`), worldId, twist, BOSS_CLEARANCE, { feature: bossFeature(week), from: 0.2, to: 0.95 });
    if (!gen) continue;
    const check = replayCourse(gen.course, gen.parLog);
    if (!check.finished || check.ticks !== gen.parTicks) continue;
    const noisy = noisyStats(gen.course);
    const c: DailyCourse = { course: gen.course, parLog: gen.parLog, parTicks: gen.parTicks, noisy, attempt: k };
    const rate = noisy.finishRate;
    if (rate >= BOSS_MIN_RATE && rate <= BOSS_MAX_RATE) return c;
    const d = rate < BOSS_MIN_RATE ? BOSS_MIN_RATE - rate : rate - BOSS_MAX_RATE;
    if (d < closestDist) {
      closestDist = d;
      closest = c;
    }
  }
  if (closest) return closest;
  const gen = generateCourse(hashString(FALLBACK_SEED_KEY), worldId, 'calm');
  if (!gen) throw new Error('fallback course failed to generate');
  return { course: gen.course, parLog: gen.parLog, parTicks: gen.parTicks, noisy: noisyStats(gen.course), attempt: -1 };
};
