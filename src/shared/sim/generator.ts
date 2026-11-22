import { COURSE_END, PLAYER_RADIUS, VIEW_H } from './constants.ts';
import { SECTIONS } from './course.ts';
import { mulberry32 } from './math.ts';
import { trace } from './replay.ts';
import { solve } from './solver.ts';
import type { Course, Hook, InputLog, Rect } from './types.ts';

/**
 * Skyline generator (SPEC §4–5).
 * 1. Lay out hooks with the prototype's tuned spacing.
 * 2. Solve the hooks-only course; the solver's line is the "par line".
 * 3. Build the skyline and hazards around the par line, leaving a clearance that
 *    shrinks section by section. The par line stays clear, so the course is solvable
 *    by construction; difficulty comes from how far a player can stray from it.
 */

/** Clearance (px) between the par line and any building/hazard, per section. */
const CLEARANCE = [150, 110, 90, 80, 62, 52] as const;
const sectionIndex = (f: number): number => {
  let i = 0;
  for (let k = 0; k < SECTIONS.length; k++) if (f >= SECTIONS[k]!.from) i = k;
  return i;
};
const clearanceAt = (x: number): number => CLEARANCE[sectionIndex(x / COURSE_END)]!;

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

const layoutHooks = (seed: number): Hook[] => {
  const R = mulberry32(seed);
  const hooks: Hook[] = [{ bx: 170, y: 130, amp: 0, freq: 0, phase: 0 }];
  let x = 170;
  while (x < COURSE_END - 260) {
    const d = x / COURSE_END;
    const gap = 150 + d * 105 + R() * 45;
    x += gap;
    const y = 95 + R() * (55 + d * 105);
    const moving = d > 0.45 && R() < 0.35 + (d > 0.85 ? 0.15 : 0);
    hooks.push({ bx: x, y, amp: moving ? 26 + R() * 22 : 0, freq: 1 + R() * 1.1, phase: R() * 6 });
  }
  return hooks;
};

export type GeneratedCourse = { course: Course; parLog: InputLog; parTicks: number };

export const generateCourse = (seed: number, worldId: string): GeneratedCourse | null => {
  const base: Course = {
    seed,
    worldId,
    end: COURSE_END,
    hooks: layoutHooks(seed),
    buildings: [],
    spikes: [],
    splits: [COURSE_END * 0.25, COURSE_END * 0.5, COURSE_END * 0.75],
    sections: SECTIONS,
  };
  const par = solve(base);
  if (!par.solved) return null;

  const env = buildEnvelope(trace(base, par.log), base.end);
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
    const spiked = sec >= 2 && R() < 0.18 + sec * 0.07;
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
    if (sec < 3 || R() > 0.3 + sec * 0.08) continue;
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

  const course: Course = { ...base, buildings, spikes };
  return { course, parLog: par.log, parTicks: par.result.ticks };
};
