import { COURSE_END, PLAYER_RADIUS, VIEW_H } from './constants.ts';
import { SECTIONS } from './course.ts';
import { mulberry32 } from './math.ts';
import { solve } from './solver.ts';
import { EMPTY_EXTRAS } from './course.ts';
import { clamp, dist } from './math.ts';
import { moverDistance } from './movers.ts';
import { replayCourse, trace } from './replay.ts';
import { BOOST_RADIUS, STAR_RADIUS } from './step.ts';
import type { Course, Drop, Hook, InputLog, Mover, MoverKind, Pickup, Rect, Twist, VisualEvent, Wind } from './types.ts';
import { SHAPES, colourHooks, colourTrace, placeCats, placeFloods, placeGates, placeShape } from './features.ts';
import type { SectionKind } from './features.ts';

/**
 * Skyline generator (SPEC §4–5).
 * 1. Lay out hooks with the prototype's tuned spacing.
 * 2. Solve the hooks-only course; the solver's line is the "par line".
 * 3. Build the skyline and hazards around the par line, leaving a clearance that
 *    shrinks section by section. The par line stays clear, so the course is solvable
 *    by construction; difficulty comes from how far a player can stray from it.
 */

/** Clearance (px) between the par line and any building/hazard, per section. */
const CLEARANCE = [150, 115, 96, 88, 72, 62] as const;
const sectionIndex = (f: number): number => {
  let i = 0;
  for (let k = 0; k < SECTIONS.length; k++) if (f >= SECTIONS[k]!.from) i = k;
  return i;
};
/** The tightest gaps (hardest mode levels): everything sits closer to the par line. */
export const BOSS_CLEARANCE = [104, 88, 76, 68, 58, 52] as const;
let clearance: readonly number[] = CLEARANCE;
let courseEnd: number = COURSE_END;
const clearanceAt = (x: number): number => clearance[sectionIndex(x / courseEnd)]!;

/** Extra shape for a course: an obstacle feature over part of it, length, pickups. */
export type GenOptions = {
  /** course length (px), default COURSE_END */
  end?: number;
  feature?: SectionKind;
  /** feature range as fractions of the course */
  from?: number;
  to?: number;
  /** how many stars (default 9, 18 on star-shower days) */
  stars?: number;
  /** Flood mode: cats to rescue on the par line */
  cats?: number;
  /** Skywriter: paint this shape */
  shape?: string;
  /** falling billboards (default on) */
  drops?: boolean;
};

/** Hanging hazards sit above release apexes, which vary a lot with release timing. */
const CEILING_FACTOR = 1.8;

const COL = 8; // envelope column width (px)

/** Highest (min y) and lowest (max y) point of the par line per column. */
type Envelope = { top: Float64Array; bottom: Float64Array };

const buildEnvelope = (path: { x: number; y: number }[], end: number): Envelope => {
  const n = Math.ceil((end + 400) / COL) + 1;
  const top = new Float64Array(n).fill(Infinity);
  const bottom = new Float64Array(n).fill(-Infinity);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const lo = Math.max(0, Math.floor(Math.min(a.x, b.x) / COL));
    const hi = Math.min(n - 1, Math.floor(Math.max(a.x, b.x) / COL));
    for (let c = lo; c <= hi; c++) {
      top[c] = Math.min(top[c]!, a.y, b.y);
      bottom[c] = Math.max(bottom[c]!, a.y, b.y);
    }
  }
  return { top, bottom };
};

const spanMax = (arr: Float64Array, x0: number, x1: number, fallback: number): number => {
  let m = -Infinity;
  for (let c = Math.max(0, Math.floor(x0 / COL)); c <= Math.min(arr.length - 1, Math.floor(x1 / COL)); c++)
    if (Number.isFinite(arr[c]!)) m = Math.max(m, arr[c]!);
  return Number.isFinite(m) ? m : fallback;
};
const spanMin = (arr: Float64Array, x0: number, x1: number, fallback: number): number => {
  let m = Infinity;
  for (let c = Math.max(0, Math.floor(x0 / COL)); c <= Math.min(arr.length - 1, Math.floor(x1 / COL)); c++)
    if (Number.isFinite(arr[c]!)) m = Math.min(m, arr[c]!);
  return Number.isFinite(m) ? m : fallback;
};

const layoutHooks = (seed: number, end: number, cranes: { from: number; to: number } | null): Hook[] => {
  const R = mulberry32(seed);
  const hooks: Hook[] = [{ bx: 170, y: 130, amp: 0, freq: 0, phase: 0 }];
  let x = 170;
  while (x < end - 260) {
    const d = x / end;
    const gap = 150 + d * 105 + R() * 45;
    x += gap;
    const y = 95 + R() * (55 + d * 105);
    const crane = cranes !== null && d >= cranes.from && d <= cranes.to;
    const moving = (d > 0.45 || crane) && R() < (crane ? 0.8 : 0.35 + (d > 0.85 ? 0.15 : 0));
    hooks.push({ bx: x, y, amp: moving ? 26 + R() * 22 : 0, freq: 1 + R() * 1.1, phase: R() * 6 });
  }
  return hooks;
};

export type GeneratedCourse = { course: Course; parLog: InputLog; parTicks: number };

export const TWISTS: readonly Twist[] = ['calm', 'windy', 'low-gravity', 'blackout', 'rush-hour', 'star-shower'];

/** Wind zones are physics, so they are placed before the par line is solved. */
const layoutWinds = (seed: number, twist: Twist, end: number, gusts: { from: number; to: number } | null): Wind[] => {
  const R = mulberry32((seed ^ 0x77bd) >>> 0);
  const winds: Wind[] = [];
  const add = (from: number, to: number, kinds: readonly ('tail' | 'head' | 'up' | 'down')[]): void => {
    const w = 260 + R() * 160;
    const x = end * (from + R() * (to - from)) - w / 2;
    const kind = kinds[Math.floor(R() * kinds.length)]!;
    const force = { tail: [380, 0], head: [-300, 0], up: [0, -900], down: [0, 520] }[kind];
    winds.push({ x, y: -600, w, h: VIEW_H + 600, ax: force[0]!, ay: force[1]! });
  };
  add(0.47, 0.62, ['tail', 'up']); // Moving Parts always has a gust
  if (twist === 'windy') {
    add(0.17, 0.28, ['tail', 'up']);
    add(0.32, 0.43, ['head', 'up', 'tail']);
    add(0.67, 0.8, ['head', 'down', 'up', 'tail']);
    add(0.86, 0.96, ['head', 'down', 'tail']);
  }
  if (gusts) {
    const n = Math.max(2, Math.round((gusts.to - gusts.from) * 6));
    for (let k = 0; k < n; k++) {
      const a = gusts.from + ((gusts.to - gusts.from) * k) / n;
      add(a, a + (gusts.to - gusts.from) / n, ['tail', 'up', 'head', 'down', 'up']);
    }
  }
  return winds;
};

export const generateCourse = (
  seed: number,
  worldId: string,
  twist: Twist = 'calm',
  gaps: readonly number[] = CLEARANCE,
  opts: GenOptions = {},
): GeneratedCourse | null => {
  clearance = gaps;
  courseEnd = opts.end ?? COURSE_END;
  try {
    return build(seed, worldId, twist, opts);
  } finally {
    clearance = CLEARANCE;
    courseEnd = COURSE_END;
  }
};

const build = (seed: number, worldId: string, twist: Twist, opts: GenOptions): GeneratedCourse | null => {
  const end = opts.end ?? COURSE_END;
  const range = opts.feature ? { from: opts.from ?? 0.3, to: opts.to ?? 0.85 } : null;
  const inFeature = (x: number): boolean => range !== null && x >= end * range.from && x <= end * range.to;
  const base: Course = {
    seed,
    worldId,
    end,
    hooks: layoutHooks(seed, end, opts.feature === 'cranes' ? range : null),
    buildings: [],
    spikes: [],
    splits: [end * 0.25, end * 0.5, end * 0.75],
    sections: SECTIONS,
    ...EMPTY_EXTRAS,
    twist,
    gravity: twist === 'low-gravity' ? 0.75 : 1,
    winds: layoutWinds(seed, twist, end, opts.feature === 'gusts' ? range : null),
  };
  const par = solve(base);
  if (!par.solved) return null;

  const path = trace(base, par.log);
  const env = buildEnvelope(path, base.end);
  const R = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const r = PLAYER_RADIUS;
  const buildings: Rect[] = [];
  const spikes: Rect[] = [];

  // --- skyline ---
  let bx = -60;
  while (bx < base.end + 300) {
    const f = Math.max(0, bx / base.end);
    const sec = sectionIndex(f);
    const w = sec >= 4 ? 40 + R() * 50 : 60 + R() * 90; // gauntlet: narrow towers
    const gap = sec >= 4 ? 6 + R() * 22 : 10 + R() * 45;
    const pad = 14;
    const pathLow = spanMax(env.bottom, bx - pad, bx + w + pad, 300);
    const spiked = (sec >= 2 || (opts.feature === 'spikes' && inFeature(bx))) && R() < 0.18 + sec * 0.07 + (opts.feature === 'spikes' && inFeature(bx) ? 0.4 : 0);
    const spikeH = spiked ? 12 : 0;
    const minRoof = pathLow + r + clearanceAt(bx + w / 2) + spikeH; // roof may not be higher than this
    const wantH = sec === 0 ? 80 + R() * 200 : 60 + R() * 380;
    const roof = Math.max(minRoof, VIEW_H - wantH);
    if (VIEW_H - roof >= 30) {
      buildings.push({ x: bx, y: roof, w, h: VIEW_H - roof });
      if (spiked) spikes.push({ x: bx, y: roof - spikeH, w, h: spikeH });
    }
    bx += w + gap;
  }

  // --- hanging hazards between hooks (from Moving Parts on) ---
  const hooks = base.hooks;
  for (let i = 1; i < hooks.length; i++) {
    const a = hooks[i - 1]!;
    const b = hooks[i]!;
    const mid = (a.bx + b.bx) / 2;
    const sec = sectionIndex(mid / base.end);
    const alley = opts.feature === 'spikes' && inFeature(mid);
    if ((sec < 3 && !alley) || R() > 0.3 + sec * 0.08 + (alley ? 0.35 : 0)) continue;
    const w = 22 + R() * 14;
    const x = mid - w / 2 + (R() - 0.5) * 40;
    const pathHigh = spanMin(env.top, x - 14, x + w + 14, 0);
    const bottom = pathHigh - r - clearanceAt(mid) * CEILING_FACTOR;
    if (bottom < 40) continue; // would hang above the screen, pointless
    const rect = { x, y: -600, w, h: bottom + 600 };
    // keep clear of every hook position the hook can reach
    const blocksHook = hooks.some(
      (h) => h.y < bottom + 30 && h.bx + h.amp + 30 > x && h.bx - h.amp - 30 < x + w,
    );
    if (!blocksHook) spikes.push(rect);
  }

  const solid: Course = { ...base, buildings, spikes };
  const extras = placeExtras(solid, path, R, opts);
  let course: Course = { ...solid, ...extras };

  // --- the featured obstacle ---
  if (range) {
    const x0 = end * range.from;
    const x1 = end * range.to;
    const FR = mulberry32((seed ^ 0x5eed) >>> 0);
    if (opts.feature === 'gates') {
      colourHooks(base.hooks as Hook[], x0 - 500, x1, FR);
      const colours = colourTrace(course, par.log);
      course = { ...course, gates: placeGates(path, colours, x0, x1, Math.max(2, Math.round((x1 - x0) / 700)), FR) };
    } else if (opts.feature === 'flood') {
      const floods = placeFloods(path, x0, x1);
      if (floods.length) course = { ...course, floods };
    }
    const more: Pickup[] = [];
    if (opts.cats) more.push(...placeCats(path, x0, x1, opts.cats, course.pickups));
    if (opts.shape) more.push(...placeShape(path, x0, x1, SHAPES[opts.shape] ?? SHAPES.heart!, [...course.buildings, ...course.spikes]));
    if (more.length) {
      // keep other pickups (boosts, stars) out of the shape's way
      const kept = course.pickups.filter((k) => more.every((m) => dist(m.x - k.x, m.y - k.y) > 50));
      course = { ...course, pickups: [...kept, ...more] };
    }
  }

  // Final check: the par run must survive everything. Remove whatever it hits (rare).
  for (let i = 0; i < 12; i++) {
    const res = replayCourse(course, par.log);
    if (res.finished && res.ticks === par.result.ticks) return { course, parLog: par.log, parTicks: par.result.ticks };
    const dx = res.deathX ?? 0;
    if (res.deathCause === 'hit' && course.movers.length) {
      const near = nearestIndex(course.movers.map((m) => m.x), dx);
      course = { ...course, movers: course.movers.filter((_, k) => k !== near) };
    } else if (res.deathCause === 'crushed' && course.drops.length) {
      const near = nearestIndex(course.drops.map((d) => d.x), dx);
      course = { ...course, drops: course.drops.filter((_, k) => k !== near) };
    } else if (res.deathCause === 'gate' && course.gates?.length) {
      const near = nearestIndex(course.gates.map((g) => g.x), dx);
      course = { ...course, gates: course.gates.filter((_, k) => k !== near) };
    } else if (res.deathCause === 'drowned' && course.floods?.length) {
      const near = nearestIndex(course.floods.map((f) => f.x0), dx);
      course = { ...course, floods: course.floods.filter((_, k) => k !== near) };
    } else {
      return null;
    }
  }
  return null;
};

const nearestIndex = (xs: number[], x: number): number => {
  let best = 0;
  xs.forEach((v, i) => {
    if (Math.abs(v - x) < Math.abs(xs[best]! - x)) best = i;
  });
  return best;
};

type Pt = { x: number; y: number };

/** Smallest distance from the par line to a point (sampled every 2 ticks). */
const parDistance = (path: readonly Pt[], x: number, y: number): number => {
  let m = Infinity;
  for (let i = 0; i < path.length; i += 2) {
    const p = path[i]!;
    if (Math.abs(p.x - x) > 400) continue;
    m = Math.min(m, dist(p.x - x, p.y - y));
  }
  return m;
};

const rectDistance = (rects: readonly Rect[], x: number, y: number): number => {
  let m = Infinity;
  for (const b of rects) m = Math.min(m, dist(x - clamp(x, b.x, b.x + b.w), y - clamp(y, b.y, b.y + b.h)));
  return m;
};

/** First path index at or after x. */
const indexAtX = (path: readonly Pt[], x: number): number => {
  for (let i = 0; i < path.length; i++) if (path[i]!.x >= x) return i;
  return path.length - 1;
};

const placeExtras = (
  c: Course,
  path: readonly Pt[],
  R: () => number,
  opts: GenOptions = {},
): Pick<Course, 'movers' | 'pickups' | 'drops' | 'events'> => {
  const r = PLAYER_RADIUS;
  const solids = [...c.buildings, ...c.spikes];
  const rush = c.twist === 'rush-hour';

  // --- moving hazards, timed so the par run slips past them ---
  const movers: Mover[] = [];
  const startF = rush ? 0.3 : 0.45;
  const spacing = rush ? 300 : 520;
  for (let x = c.end * startF + R() * 120; x < c.end * 0.95; x += spacing + R() * 200) {
    const sec = sectionIndex(x / c.end);
    const i = indexAtX(path, x);
    const p = path[i]!;
    const kinds: readonly MoverKind[] = sec <= 3 ? ['drone', 'birds'] : ['ball', 'fan', 'drone', 'birds'];
    const need = r + clearanceAt(x) * 1.05;
    let placed = false;
    for (let attempt = 0; attempt < 3 && !placed; attempt++) {
      const kind = kinds[Math.floor(R() * kinds.length)]!;
      const side = R() < 0.5 ? -1 : 1;
      const off = side * (25 + R() * 55); // near the par line, not on it
      const freq = 1.2 + R() * 1.4;
      const base: Omit<Mover, 'phase'> =
        kind === 'ball'
          ? { kind, x: p.x, y: -260, amp: 0.55 + R() * 0.3, freq: 1.6 + R() * 0.6, len: p.y + 260 + off }
          : kind === 'drone'
            ? { kind, x: p.x + off * 0.5, y: p.y + off, amp: 50 + R() * 50, freq, len: 0 }
            : kind === 'birds'
              ? { kind, x: p.x, y: p.y + off, amp: 80 + R() * 60, freq: 0.9 + R() * 0.6, len: 0 }
              : { kind, x: p.x, y: p.y + off, amp: 0, freq: 2 + R() * 1.5, len: 30 + R() * 10 };
      const centreY = kind === 'ball' ? base.y + base.len : base.y;
      if (centreY < -40 || centreY > VIEW_H - 30) continue;
      if (rectDistance(solids, base.x, centreY) < 34) continue;
      const phase0 = R() * 6.283;
      for (let k = 0; k < 16 && !placed; k++) {
        const m: Mover = { ...base, phase: phase0 + k * 0.3927 };
        let ok = true;
        for (let t = Math.max(0, i - 240); t < Math.min(path.length, i + 240) && ok; t++) {
          const q = path[t]!;
          if (moverDistance(m, t, q.x, q.y) < need) ok = false;
        }
        if (ok) {
          movers.push(m);
          placed = true;
        }
      }
    }
  }

  // --- pickups: stars just off the par line (a choice, not a freebie); boost rings ---
  const pickups: Pickup[] = [];
  const free = (x: number, y: number, rad: number): boolean =>
    y > -60 &&
    y < VIEW_H - 40 &&
    rectDistance(solids, x, y) > rad + r + 6 &&
    pickups.every((k) => dist(k.x - x, k.y - y) > 60) &&
    movers.every((m) => dist(m.x - x, m.y - y) > 70);
  const starCount = opts.stars ?? (c.twist === 'star-shower' ? 18 : 9);
  for (let n = 0, tries = 0; n < starCount && tries < starCount * 12; tries++) {
    const i = Math.floor(path.length * (0.06 + R() * 0.9));
    const a = path[i]!;
    const b = path[Math.min(path.length - 1, i + 3)]!;
    const len = dist(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    const off = (R() < 0.5 ? -1 : 1) * (r + STAR_RADIUS + 18 + R() * 46);
    const x = a.x + nx * off;
    const y = a.y + ny * off;
    if (!free(x, y, STAR_RADIUS)) continue;
    if (parDistance(path, x, y) < STAR_RADIUS + r + 3) continue;
    pickups.push({ x, y, kind: 'star', dx: 0, dy: 0 });
    n++;
  }
  for (let n = 0, tries = 0; n < 3 && tries < 40; tries++) {
    const i = Math.floor(path.length * (0.12 + R() * 0.65));
    const a = path[i]!;
    const b = path[Math.min(path.length - 1, i + 6)]!;
    const len = dist(b.x - a.x, b.y - a.y) || 1;
    const x = a.x;
    const y = a.y - (60 + R() * 40);
    if (!free(x, y, BOOST_RADIUS)) continue;
    if (parDistance(path, x, y) < BOOST_RADIUS + r + 3) continue;
    // push along the par direction, never downward
    const dx = (b.x - a.x) / len;
    const dy = Math.min(0, (b.y - a.y) / len);
    const dl = dist(dx, dy) || 1;
    pickups.push({ x, y, kind: 'boost', dx: dx / dl, dy: dy / dl });
    n++;
  }

  // --- falling billboards in The Gauntlet (they drop in front of you) ---
  const drops: Drop[] = [];
  const dropCount = opts.drops === false ? 0 : rush ? 2 : 1;
  for (let n = 0, tries = 0; n < dropCount && tries < 20; tries++) {
    const x = c.end * (0.66 + R() * 0.26);
    const i = indexAtX(path, x);
    const top = spanMin(buildEnvelope(path.slice(Math.max(0, i - 200), i + 200), c.end).top, x - 20, x + 60, 0);
    const d: Drop = { x, y: Math.min(top - 150, 60) - 80, w: 30 + R() * 14, h: 64, trigger: x - 45 - R() * 55 }; // fast players slip under it, slow ones don't
    if (drops.some((o) => Math.abs(o.x - d.x) < 400)) continue;
    drops.push(d);
    n++;
  }

  // --- visual surprises ---
  const events: VisualEvent[] = [
    { kind: 'train', x: c.end * (0.18 + R() * 0.2) },
    { kind: 'searchlight', x: c.end * (0.4 + R() * 0.2) },
    { kind: 'fireworks', x: c.end * (0.62 + R() * 0.15) },
    { kind: 'fireworks', x: c.end * 0.985 },
  ];
  return { movers, pickups, drops, events };
};
