// Modes: packs of 12 short levels, each pack built around one obstacle. Levels come from fixed
// seeds, so they're the same for everyone; every level is solved by the bot, and its star
// targets come from that solution (three stars is always possible).

import { noisyStats } from './daily.ts';
import type { DailyCourse } from './daily.ts';
import { BOSS_CLEARANCE, generateCourse } from './generator.ts';
import type { GenOptions } from './generator.ts';
import { hashString } from './math.ts';
import { replayCourse } from './replay.ts';
import type { DeathCause, InputLog, RunResult, Twist } from './types.ts';

export const MODE_IDS = ['flood', 'spikes', 'colour', 'moon', 'crane', 'gusts', 'dark'] as const;
export type ModeId = (typeof MODE_IDS)[number];
export const LEVELS_PER_MODE = 12;

export const MODE_INFO: Record<ModeId, { name: string; icon: string; color: number; blurb: string; unlock: number; goal: 'paint' | 'cats' | 'time' }> = {
  flood: { name: 'Flood', icon: '≈', color: 0x1fb6ff, blurb: 'The water is rising. Save the cats on the way.', unlock: 0, goal: 'cats' },
  spikes: { name: 'Spike Alley', icon: '▲', color: 0xff5a5f, blurb: 'Spiked roofs below, spikes hanging above. Thread the gap.', unlock: 3, goal: 'time' },
  colour: { name: 'Colour Rush', icon: '◐', color: 0xffd84a, blurb: 'Grab coloured hooks to match every gate.', unlock: 6, goal: 'time' },
  moon: { name: 'Moon Swing', icon: '☾', color: 0xb98cff, blurb: 'Low gravity: huge floaty arcs, long hang time.', unlock: 10, goal: 'time' },
  crane: { name: 'Crane Chaos', icon: '⇄', color: 0x9be564, blurb: 'Every hook is on a moving crane.', unlock: 14, goal: 'time' },
  gusts: { name: 'Gusty Heights', icon: '≋', color: 0x9fd8ff, blurb: 'Wind zones shove you up, down and backwards.', unlock: 18, goal: 'time' },
  dark: { name: 'Lights Out', icon: '◉', color: 0xffa94d, blurb: 'The city is dark. Only the hooks glow.', unlock: 22, goal: 'time' },
};


/** What to do and how you crash, shown with the demo runs. */
export const MODE_HOW: Record<ModeId, { how: string; die: string; deaths: readonly DeathCause[] }> = {
  flood: { how: 'Keep moving forward and grab the 🐱 cats. The water rises behind you.', die: 'Too slow, and the flood catches you.', deaths: ['drowned'] },
  spikes: { how: 'Swing through the gap: spikes below and spikes hanging above.', die: 'Touch a spike and you crash.', deaths: ['spiked'] },
  colour: { how: 'A coloured hook paints you its colour (● ▲ ■). Gates only let the same colour through.', die: 'Hit a gate in the wrong colour and you crash.', deaths: ['gate'] },
  moon: { how: 'Low gravity: you fly higher and fall slower. Let go a little earlier.', die: 'Float too far past the hooks and you fall.', deaths: ['fell', 'wall', 'spiked'] },
  crane: { how: 'Hooks slide on cranes. Watch where the hook will be, not where it is.', die: 'Miss a moving hook and you drop.', deaths: ['fell', 'hit', 'wall', 'spiked'] },
  gusts: { how: 'Wind zones push you up, down or back. Keep your speed through them.', die: 'The wind can blow you into a wall or the street.', deaths: ['fell', 'wall', 'spiked'] },
  dark: { how: 'The city is dark. Follow the glowing hooks and your own light.', die: 'Buildings show up late. Hit one and you crash.', deaths: ['wall', 'fell', 'spiked'] },
};

const crashCache = new Map<string, InputLog>();

/**
 * A run that crashes the way this mode kills you, for the demo: the par run, with your timing
 * slipping from some point on. Picks the first slip that dies of one of the mode's own causes
 * after a third of the level; falls back to any crash. Deterministic, cached per level.
 */
export const demoCrashLog = (lv: ModeLevel): InputLog => {
  const key = `${lv.mode}:${lv.index}`;
  const hit = crashCache.get(key);
  if (hit) return hit;
  const want = MODE_HOW[lv.mode].deaths;
  const log = lv.parLog;
  const minX = lv.course.end * 0.3;
  let fallback: InputLog | null = null;
  for (let k = 1; k < log.length; k++) {
    for (const slip of [24, 48, -18]) {
      const v = log.map((e, i) => (i >= k ? { ...e, t: e.t + slip } : e));
      if (v.some((e, i) => i > 0 && e.t <= v[i - 1]!.t) || v[0]!.t < 1) continue;
      const r = replayCourse(lv.course, v);
      if (!r.deathCause || r.deathX === null || r.deathX < minX) continue;
      if (want.includes(r.deathCause)) {
        crashCache.set(key, v);
        return v;
      }
      fallback ??= v;
    }
  }
  const out = fallback ?? [{ t: 1, hold: false, choice: 'auto' as const }];
  crashCache.set(key, out);
  return out;
};

export const isModeId = (v: unknown): v is ModeId => typeof v === 'string' && (MODE_IDS as readonly string[]).includes(v);

export type ModeLevel = DailyCourse & {
  mode: ModeId;
  index: number;
  /** what three and two stars need: dots / cats (at least) or ticks (at most) */
  three: number;
  two: number;
  /** total paint dots or cats on the level (0 for time goals) */
  total: number;
  shape: string | null;
};

const EASY = [190, 170, 155, 145, 135, 125] as const;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const twistFor = (mode: ModeId): Twist => (mode === 'moon' ? 'low-gravity' : mode === 'dark' ? 'blackout' : 'calm');

const optionsFor = (mode: ModeId, i: number): GenOptions => {
  const end = 2400 + i * 150;
  const base: GenOptions = { end, from: 0.12, to: 0.97, stars: 0, drops: i >= 6 };
  switch (mode) {
    case 'flood':
      return { ...base, feature: 'flood', cats: 3 + Math.floor(i / 3) };
    case 'colour':
      return { ...base, feature: 'gates' };
    case 'crane':
      return { ...base, feature: 'cranes' };
    case 'spikes':
      return { ...base, feature: 'spikes' };
    case 'gusts':
      return { ...base, feature: 'gusts' };
    case 'moon':
      return { ...base, stars: 3 };
    case 'dark':
      // a few stars to find in the dark (each −0.5 s)
      return { ...base, stars: 3, feature: i >= 6 ? 'cranes' : 'rooftops' };
  }
};

const cache = new Map<string, ModeLevel>();

/** modeLevel('flood', 4): the same level everywhere. Cached per process. */
export const modeLevel = (mode: ModeId, index: number, worldId = 'neon-night'): ModeLevel => {
  const key = `${mode}:${index}:${worldId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const d = index / (LEVELS_PER_MODE - 1);
  const gaps = EASY.map((e, k) => Math.round(lerp(e, BOSS_CLEARANCE[k]!, d)));
  const lo = lerp(0.35, 0.05, d);
  const hi = lerp(0.95, 0.5, d);
  const opts = optionsFor(mode, index);
  let best: { gen: NonNullable<ReturnType<typeof generateCourse>>; rate: number; noisy: ReturnType<typeof noisyStats>; k: number; par: RunResult } | null = null;
  let bestDist = Infinity;
  for (let k = 0; k < 30; k++) {
    const gen = generateCourse(hashString(`mode|${mode}|${index}|${worldId}#${k}`), worldId, twistFor(mode), gaps, opts);
    if (!gen) continue;
    const par = replayCourse(gen.course, gen.parLog);
    if (!par.finished || par.ticks !== gen.parTicks) continue;
    if (mode === 'colour' && (gen.course.gates?.length ?? 0) < 2) continue;
    if (mode === 'flood' && !(gen.course.floods?.length ?? 0)) continue;
    const noisy = noisyStats(gen.course, 40);
    const rate = noisy.finishRate;
    const dist = rate < lo ? lo - rate : rate > hi ? rate - hi : 0;
    if (dist < bestDist) {
      bestDist = dist;
      best = { gen, rate, noisy, k, par };
    }
    if (dist === 0) break;
  }
  if (!best) throw new Error(`mode level ${key} failed to generate`);
  const { gen, noisy, k, par } = best;
  const goal = MODE_INFO[mode].goal;
  const total = goal === 'paint' ? gen.course.pickups.filter((p) => p.kind === 'paint').length : goal === 'cats' ? gen.course.pickups.filter((p) => p.kind === 'cat').length : 0;
  const three = goal === 'paint' ? par.paints : goal === 'cats' ? par.cats : gen.parTicks + 180;
  const two = goal === 'paint' ? Math.ceil(par.paints * 0.6) : goal === 'cats' ? Math.ceil(par.cats / 2) : gen.parTicks + 600;
  const level: ModeLevel = {
    course: { ...gen.course, sections: [{ name: `${MODE_INFO[mode].name} ${index + 1}`, from: 0 }] },
    parLog: gen.parLog,
    parTicks: gen.parTicks,
    noisy,
    attempt: k,
    mode,
    index,
    three,
    two,
    total,
    shape: opts.shape ?? null,
  };
  cache.set(key, level);
  if (cache.size > 60) cache.delete(cache.keys().next().value ?? '');
  return level;
};

/** Stars for a run on a level: 1 for finishing, +1 at `two`, +1 at `three`. */
export const starsFor = (lv: Pick<ModeLevel, 'mode' | 'two' | 'three'>, r: Pick<RunResult, 'finished' | 'ticks' | 'paints' | 'cats'>): number => {
  if (!r.finished) return 0;
  const goal = MODE_INFO[lv.mode].goal;
  const v = goal === 'paint' ? r.paints : goal === 'cats' ? r.cats : r.ticks;
  const meets = (t: number): boolean => (goal === 'time' ? v <= t : v >= t);
  return 1 + (meets(lv.two) ? 1 : 0) + (meets(lv.three) ? 1 : 0);
};

/** Stars from a daily medal. */
export const DAILY_STARS = { bronze: 1, silver: 2, gold: 3 } as const;

export const modeUnlocked = (mode: ModeId, totalStars: number): boolean => totalStars >= MODE_INFO[mode].unlock;
/** Level n of a pack opens once level n - 1 has a star. `stars[i]` = best stars on level i. */
export const levelUnlocked = (stars: readonly number[], index: number): boolean => index === 0 || (stars[index - 1] ?? 0) > 0;
