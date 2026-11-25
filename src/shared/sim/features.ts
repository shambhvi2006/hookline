// Section features: colour gates, floods, rescue cats and Skywriter paint shapes.
// All are placed around the par line (the solver's run), so a course that has them is still
// solvable by construction. Pure functions of their inputs; no Math.sin/cos (see math.ts).

import { DT, FALL_MARGIN, PLAYER_RADIUS, VIEW_H } from './constants.ts';
import { clamp, dist } from './math.ts';
import { PAINT_RADIUS, newPlayer, step } from './step.ts';
import type { Course, Flood, Gate, Hook, Input, InputLog, Pickup, Rect } from './types.ts';

type Pt = { x: number; y: number };

export const COLOR_COUNT = 3;

/** The obstacle a stretch of course is built around (Endless zones, daily feature, modes). */
export type SectionKind = 'rooftops' | 'spikes' | 'cranes' | 'gates' | 'gusts' | 'flood';
export const SECTION_INFO: Record<SectionKind, { name: string; day: string; blurb: string }> = {
  rooftops: { name: 'Rooftops', day: 'Rooftop', blurb: 'Land on roofs, keep off the walls.' },
  spikes: { name: 'Spike Alley', day: 'Spike', blurb: 'Spiked roofs and hanging spikes everywhere.' },
  cranes: { name: 'Crane Yard', day: 'Crane', blurb: 'Hooks on cranes, sliding back and forth.' },
  gates: { name: 'Colour Gates', day: 'Colour', blurb: 'Grab a coloured hook to match the next gate.' },
  gusts: { name: 'Gusty Heights', day: 'Gusty', blurb: 'Wind zones push you around.' },
  flood: { name: 'Flood Run', day: 'Flood', blurb: 'The water rises behind you. Keep moving, stay high.' },
};

/** Gives hooks in [x0, x1) a colour; neighbours tend to differ so you have to choose. */
export const colourHooks = (hooks: Hook[], x0: number, x1: number, R: () => number): void => {
  let last = -1;
  for (const h of hooks) {
    if (h.bx < x0 || h.bx >= x1) continue;
    if (R() < 0.45) continue; // plain hooks keep your colour
    let c = Math.floor(R() * COLOR_COUNT);
    if (c === last && R() < 0.7) c = (c + 1 + Math.floor(R() * 2)) % COLOR_COUNT;
    h.color = c;
    last = c;
  }
};

/** Replays a log and records the player's colour at every tick (index = tick). */
export const colourTrace = (course: Course, log: InputLog, start?: { player: ReturnType<typeof newPlayer>; input: Input; i: number }, untilX = Infinity): number[] => {
  const p = start ? { ...start.player, splitTicks: [...start.player.splitTicks], picked: [...start.player.picked], dropTicks: [...start.player.dropTicks], floodTicks: [...start.player.floodTicks] } : newPlayer(course);
  const input: Input = start ? { ...start.input } : { hold: false, choice: 'auto' };
  let i = start?.i ?? 0;
  const out: number[] = [];
  out[p.tick] = p.color;
  while (!p.dead && !p.finished && p.x < untilX) {
    const t = p.tick + 1;
    while (i < log.length && log[i]!.t <= t) {
      input.hold = log[i]!.hold;
      input.choice = log[i]!.choice;
      i++;
    }
    step(course, p, input);
    out[p.tick] = p.color;
  }
  return out;
};

/** First path index at or after x (path[i] = position at tick first + i). */
const indexAtX = (path: readonly Pt[], x: number, from = 0): number => {
  for (let i = from; i < path.length; i++) if (path[i] && path[i]!.x >= x) return i;
  return -1;
};

/**
 * Gates in [x0, x1): each takes the par line's colour where the par line crosses it (the par
 * must have held that colour for a while, so you have time to see it coming).
 */
export const placeGates = (path: readonly Pt[], colours: readonly number[], x0: number, x1: number, count: number, R: () => number): Gate[] => {
  const gates: Gate[] = [];
  const span = x1 - x0;
  for (let n = 0; n < count; n++) {
    for (let tries = 0; tries < 8; tries++) {
      const x = x0 + span * ((n + 0.25 + R() * 0.5) / count);
      if (gates.some((g) => Math.abs(g.x - x) < 220)) continue;
      const i = indexAtX(path, x);
      if (i < 40) continue;
      const c = colours[i];
      if (c === undefined || c < 0) continue;
      let steady = true;
      for (let k = i - 40; k <= i + 12 && steady; k++) if (colours[k] !== undefined && colours[k] !== c) steady = false;
      if (!steady) continue;
      gates.push({ x, y: -600, h: VIEW_H + FALL_MARGIN + 600, color: c });
      break;
    }
  }
  return gates;
};

/**
 * A flood over [x0, x1): as fast as possible while the par line always stays a margin above
 * the water. Returns null if the par line runs too low for a meaningful flood.
 */
/** Floods as waves: back-to-back stretches of about `wave` px, each rising from the street. */
export const placeFloods = (path: readonly Pt[], x0: number, x1: number, wave = 900): Flood[] => {
  const n = Math.max(1, Math.round((x1 - x0) / wave));
  const out: Flood[] = [];
  for (let k = 0; k < n; k++) {
    const f = placeFlood(path, x0 + ((x1 - x0) * k) / n, x0 + ((x1 - x0) * (k + 1)) / n);
    if (f) out.push(f);
  }
  return out;
};

export const placeFlood = (path: readonly Pt[], x0: number, x1: number, margin = 46): Flood | null => {
  const te = indexAtX(path, x0);
  if (te < 0) return null;
  const base = VIEW_H + FALL_MARGIN;
  let rise = 160;
  for (let t = te + 1; t < path.length; t++) {
    const q = path[t];
    if (!q) continue;
    if (q.x > x1 + 600) break; // well past it: can't swing back
    if (q.x < x0 || q.x > x1) continue;
    const room = base - q.y - PLAYER_RADIUS - margin;
    if (room <= 0) return null;
    rise = Math.min(rise, room / ((t - te) * DT));
  }
  rise = Math.floor(rise * 0.85);
  if (rise < 18) return null;
  return { x0, x1, rise, top: 140 };
};

const rectDistance = (rects: readonly Rect[], x: number, y: number): number => {
  let m = Infinity;
  for (const b of rects) m = Math.min(m, dist(x - clamp(x, b.x, b.x + b.w), y - clamp(y, b.y, b.y + b.h)));
  return m;
};

/** Cats sitting right on the par line in [x0, x1): saving all of them is always possible. */
export const placeCats = (path: readonly Pt[], x0: number, x1: number, n: number, avoid: readonly Pickup[]): Pickup[] => {
  const a = indexAtX(path, x0);
  let b = indexAtX(path, x1);
  if (a < 0) return [];
  if (b < 0) b = path.length - 1;
  const cats: Pickup[] = [];
  for (let k = 0; k < n; k++) {
    const q = path[Math.floor(a + ((b - a) * (k + 0.5)) / n)];
    if (!q || q.y < -40) continue;
    if ([...avoid, ...cats].some((o) => dist(o.x - q.x, o.y - q.y) < 70)) continue;
    cats.push({ x: q.x, y: q.y, kind: 'cat', dx: 0, dy: 0 });
  }
  return cats;
};

// ---------------------------------------------------------------- Skywriter shapes

/** Outlines in a -1..1 box (y down). Closed shapes repeat their first point. */
export const SHAPES: Record<string, readonly Pt[]> = {
  heart: [
    { x: 0, y: -0.45 }, { x: 0.25, y: -0.85 }, { x: 0.65, y: -0.9 }, { x: 0.95, y: -0.55 }, { x: 0.9, y: -0.1 },
    { x: 0.5, y: 0.4 }, { x: 0, y: 0.9 }, { x: -0.5, y: 0.4 }, { x: -0.9, y: -0.1 }, { x: -0.95, y: -0.55 },
    { x: -0.65, y: -0.9 }, { x: -0.25, y: -0.85 }, { x: 0, y: -0.45 },
  ],
  star: [
    { x: 0, y: -1 }, { x: 0.24, y: -0.32 }, { x: 0.95, y: -0.31 }, { x: 0.38, y: 0.12 }, { x: 0.59, y: 0.81 },
    { x: 0, y: 0.4 }, { x: -0.59, y: 0.81 }, { x: -0.38, y: 0.12 }, { x: -0.95, y: -0.31 }, { x: -0.24, y: -0.32 }, { x: 0, y: -1 },
  ],
  lightning: [{ x: 0.2, y: -1 }, { x: -0.45, y: 0.1 }, { x: 0.05, y: 0.1 }, { x: -0.25, y: 1 }, { x: 0.5, y: -0.2 }, { x: 0, y: -0.2 }, { x: 0.35, y: -1 }],
  cat: [
    { x: -0.8, y: 0.8 }, { x: -0.95, y: 0 }, { x: -0.75, y: -0.95 }, { x: -0.35, y: -0.5 }, { x: 0.35, y: -0.5 },
    { x: 0.75, y: -0.95 }, { x: 0.95, y: 0 }, { x: 0.8, y: 0.8 }, { x: -0.8, y: 0.8 },
  ],
  diamond: [{ x: 0, y: -1 }, { x: 0.75, y: 0 }, { x: 0, y: 1 }, { x: -0.75, y: 0 }, { x: 0, y: -1 }],
  wave: [{ x: -1, y: 0 }, { x: -0.75, y: -0.6 }, { x: -0.5, y: 0 }, { x: -0.25, y: 0.6 }, { x: 0, y: 0 }, { x: 0.25, y: -0.6 }, { x: 0.5, y: 0 }, { x: 0.75, y: 0.6 }, { x: 1, y: 0 }],
  crown: [{ x: -1, y: 0.7 }, { x: -1, y: -0.6 }, { x: -0.5, y: 0 }, { x: 0, y: -0.9 }, { x: 0.5, y: 0 }, { x: 1, y: -0.6 }, { x: 1, y: 0.7 }, { x: -1, y: 0.7 }],
  smile: [{ x: -0.9, y: -0.1 }, { x: -0.6, y: 0.45 }, { x: 0, y: 0.75 }, { x: 0.6, y: 0.45 }, { x: 0.9, y: -0.1 }],
  arrow: [{ x: -1, y: 0 }, { x: 0.6, y: 0 }, { x: 0.15, y: -0.6 }, { x: 1, y: 0 }, { x: 0.15, y: 0.6 }, { x: 0.6, y: 0 }],
  moon: [{ x: 0.2, y: -1 }, { x: -0.5, y: -0.7 }, { x: -0.85, y: 0 }, { x: -0.5, y: 0.7 }, { x: 0.2, y: 1 }, { x: -0.1, y: 0.5 }, { x: -0.25, y: 0 }, { x: -0.1, y: -0.5 }, { x: 0.2, y: -1 }],
  house: [{ x: -0.8, y: 1 }, { x: -0.8, y: -0.1 }, { x: 0, y: -0.9 }, { x: 0.8, y: -0.1 }, { x: 0.8, y: 1 }, { x: -0.8, y: 1 }],
  zigzag: [{ x: -1, y: 0.5 }, { x: -0.6, y: -0.5 }, { x: -0.2, y: 0.5 }, { x: 0.2, y: -0.5 }, { x: 0.6, y: 0.5 }, { x: 1, y: -0.5 }],
};

/** n points spread evenly along a polyline. */
export const samplePolyline = (pts: readonly Pt[], n: number): Pt[] => {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    seg.push(d);
    total += d;
  }
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) {
    let want = (total * k) / (n - 1 || 1);
    let i = 0;
    while (i < seg.length - 1 && want > seg[i]!) want -= seg[i++]!;
    const a = pts[i]!;
    const b = pts[i + 1] ?? a;
    const f = seg[i] ? Math.min(1, want / seg[i]!) : 0;
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
};

/**
 * Paint dots in the shape, placed (and sized) where the par line passes through as many of
 * them as possible: that many dots are always reachable.
 */
export const placeShape = (path: readonly Pt[], x0: number, x1: number, shape: readonly Pt[], solids: readonly Rect[], n = 26): Pickup[] => {
  const a = Math.max(1, indexAtX(path, x0));
  let b = indexAtX(path, x1);
  if (b < 0) b = path.length - 1;
  const reach = (PAINT_RADIUS + PLAYER_RADIUS - 1) ** 2;
  let best: Pt[] = [];
  let bestScore = -1;
  for (const size of [150, 120, 95]) {
    const dots0 = samplePolyline(shape, n).map((q) => ({ x: q.x * size, y: q.y * size * 0.85 }));
    for (let t = a; t < b; t += 12) {
      const c = path[t];
      if (!c) continue;
      for (const dy of [-size * 0.35, 0, size * 0.35]) {
        const dots = dots0.map((q) => ({ x: c.x + q.x, y: c.y + dy + q.y }));
        if (dots.some((q) => q.y < -30 || q.y > VIEW_H - 50 || q.x < x0 || q.x > x1 || rectDistance(solids, q.x, q.y) < PAINT_RADIUS + 4)) continue;
        let score = 0;
        const lo = Math.max(0, t - 420);
        const hi = Math.min(path.length - 1, t + 420);
        for (const q of dots) {
          for (let s = lo; s <= hi; s++) {
            const p = path[s];
            if (!p) continue;
            const dx = p.x - q.x;
            const dyy = p.y - q.y;
            if (dx * dx + dyy * dyy < reach) {
              score++;
              break;
            }
          }
        }
        if (score > bestScore) {
          bestScore = score;
          best = dots;
        }
      }
    }
  }
  return best.map((q) => ({ x: q.x, y: q.y, kind: 'paint' as const, dx: 0, dy: 0 }));
};
