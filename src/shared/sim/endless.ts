// Endless mode: a city that keeps going, generated zone by zone as you swing.
//
// Same idea as the daily generator, done in stretches: lay out hooks, extend the par line
// (the solver's run) through them, then build the skyline and hazards around it. The par
// line runs one zone ahead of the buildings, so every zone is solvable by construction and
// nothing ever changes behind or near the player. Everything is a pure function of the seed,
// so the server rebuilds exactly the same city to check a run.

import { PLAYER_RADIUS, RANGE, START_X, TICKS_PER_SECOND, VIEW_H } from './constants.ts';
import { clamp, dist, hashString, mulberry32 } from './math.ts';
import { moverDistance } from './movers.ts';
import { toResult } from './replay.ts';
import { solveFrom } from './solver.ts';
import { BOOST_RADIUS, newPlayer, step } from './step.ts';
import type { Power } from './powers.ts';
import type { Course, Flood, Gate, Hook, Input, InputLog, Mover, MoverKind, Pickup, PlayerState, Rect, RunResult, Wind } from './types.ts';
import { SECTION_INFO, colourHooks, colourTrace, placeFloods, placeGates } from './features.ts';
import type { SectionKind } from './features.ts';

export const ZONE_W = 2000; // px per zone (200 m)
export const ENDLESS_MAX_TICKS = TICKS_PER_SECOND * 60 * 15; // 15 minutes
/** Each zone is built around one obstacle; new ones arrive as you go further (see SECTION_INFO). */
const ZONE_PLAN: readonly SectionKind[] = ['rooftops', 'spikes', 'rooftops', 'cranes', 'gates', 'spikes', 'gusts', 'flood'];
const LATER: readonly SectionKind[] = ['spikes', 'cranes', 'gates', 'gusts', 'flood'];
export const zoneKind = (k: number): SectionKind => {
  if (k < ZONE_PLAN.length) return ZONE_PLAN[k]!;
  const prev = k === ZONE_PLAN.length ? ZONE_PLAN[ZONE_PLAN.length - 1]! : zoneKind(k - 1);
  const pool = LATER.filter((x) => x !== prev);
  return pool[hashString(`zone:${k}`) % pool.length]!;
};
export const ZONE_NAMES = ZONE_PLAN.map((k) => SECTION_INFO[k].name);
const MAX_ZONE = 7; // difficulty stops ramping here (then clearance shrinks a little more)

export const endlessSeed = (day: string): number => hashString(`endless:${day}`);
export const zoneOf = (x: number): number => Math.max(0, Math.floor(x / ZONE_W));
export const zoneName = (k: number): string => SECTION_INFO[zoneKind(k)].name;
/** Distance score in metres (10 px = 1 m) from the start line. */
export const metres = (x: number): number => Math.max(0, Math.floor((x - START_X) / 10));

const diff = (k: number): number => Math.min(1, k / MAX_ZONE);
/** Clearance between the par line and anything that kills, per zone. */
export const zoneClearance = (k: number): number => (k <= MAX_ZONE ? 150 - (88 * k) / MAX_ZONE : Math.max(50, 62 - (k - MAX_ZONE) * 2));

const CEILING_FACTOR = 1.8;
const COL = 8;
const SOLVE_BUDGET = 250_000;
const LOOKAHEAD = 600; // px the par search looks past each zone boundary (more if needed)

type Pt = { x: number; y: number };

export class Endless {
  readonly seed: number;
  readonly course: Course;
  /** Zones whose buildings and hazards are final: the course is complete for x < ready * ZONE_W. */
  ready = 0;
  /** True if the par line could not be extended (the city stops there). */
  broken = false;

  private readonly hooks: Hook[] = [];
  private readonly buildings: Rect[] = [];
  private readonly spikes: Rect[] = [];
  private readonly pickups: Pickup[] = [];
  private readonly movers: Mover[] = [];
  private readonly winds: Wind[] = [];
  private readonly gates: Gate[] = [];
  private readonly floods: Flood[] = [];
  private readonly windZones = new Set<number>();
  private cursor = 170; // x of the last hook laid out
  private laidOut = 0; // zones with hooks
  private solved = 0; // zones the par line has crossed
  private parEnd: PlayerState;
  private parPrev: Input = { hold: false, choice: 'auto' };
  private readonly parLog: InputLog = [];
  /** Par position at every tick (index = tick). */
  private readonly path: Pt[] = [];
  private readonly zoneTick: number[] = [0]; // first par tick in each zone
  private check: PlayerState; // the par line replayed on the finished city
  private checkInput: Input = { hold: false, choice: 'auto' };
  private checkIdx = 0;

  constructor(seed: number, worldId = 'neon-night') {
    this.seed = seed;
    this.course = {
      seed,
      worldId,
      end: 1e9,
      hooks: this.hooks,
      buildings: this.buildings,
      spikes: this.spikes,
      splits: [],
      sections: [{ name: 'Endless', from: 0 }],
      twist: 'calm',
      gravity: 1,
      pickups: this.pickups,
      movers: this.movers,
      winds: this.winds,
      drops: [],
      events: [],
      maxTicks: ENDLESS_MAX_TICKS,
      gates: this.gates,
      floods: this.floods,
    };
    this.parEnd = newPlayer(this.course);
    this.check = newPlayer(this.course);
    this.path.push({ x: this.parEnd.x, y: this.parEnd.y });
  }

  /** x up to which the city is final. */
  get readyX(): number {
    return this.ready * ZONE_W;
  }

  /** Makes sure everything within one zone ahead of x is built. */
  ensure(x: number): void {
    while (!this.broken && this.readyX < x + ZONE_W) this.next();
  }

  /** Builds one more zone (call a few per frame to stay ahead without hitches). */
  next(): void {
    if (this.broken) return;
    const k = this.ready;
    while (this.laidOut < k + 3) this.layout(this.laidOut++);
    while (!this.broken && this.solved < k + 2) this.solveZone(this.solved++);
    if (this.broken) return;
    const marks = [this.movers.length, this.pickups.length, this.buildings.length, this.spikes.length, this.gates.length, this.floods.length] as const;
    this.build(k);
    this.verify(k, ...marks);
    if (this.broken) return;
    this.ready++;
  }

  // ------------------------------------------------------------ hooks + par line

  private rng(k: number, salt: number): () => number {
    return mulberry32((this.seed ^ Math.imul(k + 1, 0x9e3779b1) ^ salt) >>> 0);
  }

  /** Hooks for zone k. `retry` > 0 lays them out again, easier, after a failed solve. */
  private layout(k: number, retry = 0): void {
    // Gusty Heights: wind zones are physics, so they go in before the par line is solved
    if (zoneKind(k) === 'gusts' && !this.windZones.has(k)) {
      this.windZones.add(k);
      const W = this.rng(k, 0x77bd);
      for (let i = 0; i < 3; i++) {
        const w = 260 + W() * 160;
        const x = k * ZONE_W + 200 + i * 560 + W() * 120;
        const kind = Math.floor(W() * 4);
        const force = [
          [380, 0],
          [-260, 0],
          [0, -900],
          [0, 480],
        ][kind]!;
        this.winds.push({ x, y: -600, w, h: VIEW_H + 600, ax: force[0]!, ay: force[1]! });
      }
    }
    const R = this.rng(k, 0x41c6 + retry * 0x1f3);
    const d = diff(k) * (1 - retry * 0.22);
    if (k === 0 && this.hooks.length === 0) this.hooks.push({ bx: 170, y: 130, amp: 0, freq: 0, phase: 0 });
    const end = (k + 1) * ZONE_W;
    while (this.cursor < end) {
      const gap = 150 + d * 105 + R() * 45;
      this.cursor += gap;
      const y = 95 + R() * (55 + d * 105);
      const crane = zoneKind(k) === 'cranes';
      const moving = (k >= 2 || crane) && retry < 2 && R() < (crane ? 0.75 : 0.12 + d * 0.3);
      this.hooks.push({ bx: this.cursor, y, amp: moving ? 26 + R() * 22 : 0, freq: 1 + R() * 1.1, phase: R() * 6 });
    }
  }

  /**
   * Throws away the hooks beyond `cut` and lays them out again (easier). Safe: nothing has
   * used them yet: the par line has not reached them and players are always a zone behind.
   */
  private relayout(cut: number, retry: number): void {
    let n = this.hooks.length;
    while (n > 1 && this.hooks[n - 1]!.bx > cut) n--;
    this.hooks.length = n;
    this.cursor = this.hooks[n - 1]!.bx;
    for (let z = zoneOf(this.cursor); z < this.laidOut; z++) this.layout(z, retry);
  }

  /**
   * Extends the par line across zone k. The solver looks past the boundary, but we only keep
   * its run up to a release after the boundary that is followed by another grab: the next
   * zone then starts exactly where the solver was about to choose again, from a state that is
   * known to have a way on (a lone long jump at the end of the lookahead does not count).
   */
  private solveZone(k: number): void {
    for (let retry = 0; retry <= 4; retry++) {
      if (retry > 0) this.relayout(this.parEnd.x + RANGE + 90, retry);
      if (this.trySolveZone(k)) return;
    }
    this.broken = true;
  }

  private trySolveZone(k: number): boolean {
    const boundary = (k + 1) * ZONE_W;
    const start = { ...this.parEnd, finished: false, splitTicks: [], picked: [], dropTicks: [], floodTicks: [...this.parEnd.floodTicks] };
    for (let look = 1; look <= 4; look++) {
      const course: Course = { ...this.course, buildings: [], spikes: [], pickups: [], movers: [], end: boundary + LOOKAHEAD * look };
      const res = solveFrom(course, start, this.parPrev, SOLVE_BUDGET);
      if (!res.solved) break;
      const p = { ...start };
      const input: Input = { ...this.parPrev };
      const path: Pt[] = [];
      let i = 0;
      let crossed = -1;
      let commit: { p: PlayerState; input: Input; i: number } | null = null;
      let found = false;
      while (!p.dead && !p.finished) {
        const t = p.tick + 1;
        while (i < res.log.length && res.log[i]!.t <= t) {
          input.hold = res.log[i]!.hold;
          input.choice = res.log[i]!.choice;
          i++;
        }
        const wasHooked = p.hook !== -1;
        step(course, p, input);
        path.push({ x: p.x, y: p.y });
        if (crossed < 0 && p.x >= boundary) crossed = p.tick;
        if (commit && p.hook !== -1) {
          found = true; // a grab after the release we picked
          break;
        }
        if (!commit && crossed >= 0 && wasHooked && p.hook === -1 && !input.hold) commit = { p: { ...p }, input: { ...input }, i };
      }
      if (!found && look < 4) continue;
      const end = commit ?? { p, input, i };
      const first = start.tick + 1;
      for (let t = first; t <= end.p.tick; t++) this.path[t] = path[t - first]!;
      this.path.length = end.p.tick + 1;
      this.parLog.push(...res.log.slice(0, end.i));
      this.parPrev = { ...end.input };
      this.parEnd = { ...end.p, finished: false };
      this.zoneTick[k + 1] = crossed >= 0 ? crossed : end.p.tick;
      return true;
    }
    return false;
  }

  /**
   * Replays the par line through zone k on the finished city. It should follow the hooks-only
   * line exactly; if a boost ring or hazard got in the way after all, that piece is removed.
   */
  private verify(k: number, firstMover: number, firstPickup: number, firstBuilding: number, firstSpike: number, firstGate: number, firstFlood: number): void {
    const boundary = (k + 1) * ZONE_W;
    for (let attempt = 0; attempt < 12; attempt++) {
      const p = { ...this.check, splitTicks: [], picked: [...this.check.picked], dropTicks: [], floodTicks: [...this.check.floodTicks] };
      const input: Input = { ...this.checkInput };
      let i = this.checkIdx;
      let ok = true;
      while (p.x < boundary) {
        const t = p.tick + 1;
        while (i < this.parLog.length && this.parLog[i]!.t <= t) {
          input.hold = this.parLog[i]!.hold;
          input.choice = this.parLog[i]!.choice;
          i++;
        }
        step(this.course, p, input);
        const q = this.path[p.tick];
        if (p.dead || !q || q.x !== p.x || q.y !== p.y) {
          ok = false;
          break;
        }
      }
      if (ok) {
        this.check = p;
        this.checkInput = input;
        this.checkIdx = i;
        return;
      }
      const nearest = <T extends { x: number }>(arr: T[], from: number): void => {
        let best = -1;
        for (let j = from; j < arr.length; j++) if (best < 0 || Math.abs(arr[j]!.x - p.x) < Math.abs(arr[best]!.x - p.x)) best = j;
        if (best >= 0) arr.splice(best, 1);
      };
      if (p.picked.length > this.check.picked.length) {
        // touched a boost ring: drop it (it is one of this zone's)
        const idx = p.picked[this.check.picked.length]!;
        if (idx >= firstPickup) this.pickups.splice(idx, 1);
        else nearest(this.movers, firstMover);
      } else if (p.dead === 'hit') nearest(this.movers, firstMover);
      else if (p.dead === 'wall') nearest(this.buildings, firstBuilding);
      else if (p.dead === 'spiked') nearest(this.spikes, firstSpike);
      else if (p.dead === 'gate') nearest(this.gates, firstGate);
      else if (p.dead === 'drowned' && this.floods.length > firstFlood) this.floods.length = firstFlood;
      else break;
    }
    // could not repair (never seen in tests): stop the city here rather than ship an unfair zone
    this.broken = true;
  }

  // ------------------------------------------------------------ skyline + hazards

  private build(k: number): void {
    const x0 = k * ZONE_W;
    const x1 = x0 + ZONE_W;
    const d = diff(k);
    const clear = zoneClearance(k);
    const r = PLAYER_RADIUS;
    const R = this.rng(k, 0x9e37);
    const kind = zoneKind(k);
    const path = this.path;
    const t0 = Math.max(0, (this.zoneTick[k] ?? 0) - 360);
    const t1 = Math.min(path.length - 1, (this.zoneTick[k + 1] ?? path.length - 1) + 360);

    // par envelope (highest / lowest point per column) around this zone
    const ex0 = x0 - 240;
    const n = Math.ceil((ZONE_W + 480) / COL) + 1;
    const top = new Float64Array(n).fill(Infinity);
    const bottom = new Float64Array(n).fill(-Infinity);
    for (let t = t0 + 1; t <= t1; t++) {
      const a = path[t - 1]!;
      const b = path[t]!;
      const lo = Math.max(0, Math.floor((Math.min(a.x, b.x) - ex0) / COL));
      const hi = Math.min(n - 1, Math.floor((Math.max(a.x, b.x) - ex0) / COL));
      for (let c = lo; c <= hi; c++) {
        top[c] = Math.min(top[c]!, a.y, b.y);
        bottom[c] = Math.max(bottom[c]!, a.y, b.y);
      }
    }
    const span = (arr: Float64Array, a: number, b: number, max: boolean, fallback: number): number => {
      let m = max ? -Infinity : Infinity;
      const lo = Math.max(0, Math.floor((a - ex0) / COL));
      const hi = Math.min(n - 1, Math.floor((b - ex0) / COL));
      for (let c = lo; c <= hi; c++) if (Number.isFinite(arr[c]!)) m = max ? Math.max(m, arr[c]!) : Math.min(m, arr[c]!);
      return Number.isFinite(m) ? m : fallback;
    };

    // skyline: buildings never cross into the next zone
    const newSolids: Rect[] = [];
    let bx = k === 0 ? -60 : x0 + R() * 30;
    while (bx < x1 - 30) {
      const narrow = k >= 4 && R() < 0.3 + d * 0.4;
      let w = narrow ? 40 + R() * 50 : 60 + R() * 90;
      const gap = narrow ? 6 + R() * 22 : 10 + R() * 45;
      w = Math.min(w, x1 - 4 - bx);
      const alley = kind === 'spikes';
      const spiked = (k >= 2 || alley) && R() < 0.1 + d * 0.32 + (alley ? 0.35 : 0);
      const spikeH = spiked ? 12 : 0;
      const pathLow = span(bottom, bx - 14, bx + w + 14, true, 300);
      const minRoof = pathLow + r + clear + spikeH;
      const wantH = k === 0 ? 80 + R() * 200 : 60 + R() * 380;
      const roof = Math.max(minRoof, VIEW_H - wantH);
      if (w >= 30 && VIEW_H - roof >= 30) {
        const b = { x: bx, y: roof, w, h: VIEW_H - roof };
        this.buildings.push(b);
        newSolids.push(b);
        if (spiked) {
          const s = { x: bx, y: roof - spikeH, w, h: spikeH };
          this.spikes.push(s);
          newSolids.push(s);
        }
      }
      bx += w + gap;
    }

    // hanging hazards between hooks
    if (k >= 3 || kind === 'spikes') {
      const hooks = this.hooks;
      for (let i = 1; i < hooks.length; i++) {
        const a = hooks[i - 1]!;
        const b = hooks[i]!;
        const mid = (a.bx + b.bx) / 2;
        if (mid < x0 || mid >= x1) continue;
        if (R() > 0.25 + d * 0.25 + (kind === 'spikes' ? 0.3 : 0)) continue;
        const w = 22 + R() * 14;
        const x = mid - w / 2 + (R() - 0.5) * 40;
        const bot = span(top, x - 14, x + w + 14, false, 0) - r - clear * CEILING_FACTOR;
        if (bot < 40) continue;
        const blocksHook = hooks.some((h) => h.y < bot + 30 && h.bx + h.amp + 30 > x && h.bx - h.amp - 30 < x + w);
        if (blocksHook) continue;
        const s = { x, y: -600, w, h: bot + 600 };
        this.spikes.push(s);
        newSolids.push(s);
      }
    }

    const solids = [...this.buildings.filter((b) => b.x + b.w > x0 - 300), ...this.spikes.filter((s) => s.x + s.w > x0 - 300)];
    const rectDistance = (x: number, y: number): number => {
      let m = Infinity;
      for (const b of solids) m = Math.min(m, dist(x - clamp(x, b.x, b.x + b.w), y - clamp(y, b.y, b.y + b.h)));
      return m;
    };
    const indexAtX = (x: number): number => {
      for (let t = t0; t <= t1; t++) if (path[t]!.x >= x) return t;
      return t1;
    };
    const parDistance = (x: number, y: number): number => {
      let m = Infinity;
      for (let t = t0; t <= t1; t += 2) {
        const p = path[t]!;
        if (Math.abs(p.x - x) < 400) m = Math.min(m, dist(p.x - x, p.y - y));
      }
      return m;
    };

    // moving hazards, timed so the par line slips past
    const c0 = this.zoneTick[Math.max(0, k - 1)] ?? 0;
    if (k >= 2) {
      const spacing = 760 - d * 360;
      const kinds: readonly MoverKind[] = k < 5 ? ['drone', 'birds'] : ['ball', 'fan', 'drone', 'birds'];
      const need = r + clear * 1.05;
      for (let x = x0 + 80 + R() * 200; x < x1 - 80; x += spacing + R() * 200) {
        const i = indexAtX(x);
        const p = path[i]!;
        let placed = false;
        for (let attempt = 0; attempt < 3 && !placed; attempt++) {
          const kind = kinds[Math.floor(R() * kinds.length)]!;
          const off = (R() < 0.5 ? -1 : 1) * (25 + R() * 55);
          const freq = 1.2 + R() * 1.4;
          const base: Omit<Mover, 'phase'> =
            kind === 'ball'
              ? { kind, x: p.x, y: -260, amp: 0.55 + R() * 0.3, freq: 1.6 + R() * 0.6, len: p.y + 260 + off }
              : kind === 'drone'
                ? { kind, x: p.x + off * 0.5, y: p.y + off, amp: 50 + R() * 50, freq, len: 0 }
                : kind === 'birds'
                  ? { kind, x: p.x, y: p.y + off, amp: 80 + R() * 60, freq: 0.9 + R() * 0.6, len: 0 }
                  : { kind, x: p.x, y: p.y + off, amp: 0, freq: 2 + R() * 1.5, len: 30 + R() * 10 };
          const cy = kind === 'ball' ? base.y + base.len : base.y;
          if (cy < -40 || cy > VIEW_H - 30 || rectDistance(base.x, cy) < 34) continue;
          const phase0 = R() * 6.283;
          for (let s = 0; s < 16 && !placed; s++) {
            const m: Mover = { ...base, phase: phase0 + s * 0.3927 };
            let ok = true;
            // every moment the par line is within the hazard's reach (a long chain reaches far)
            const reach = m.len + (m.kind === 'ball' ? 0 : m.amp) + need + 20;
            for (let t = c0; t < path.length && ok; t++) {
              const q = path[t]!;
              if (Math.abs(q.x - m.x) < reach && moverDistance(m, t, q.x, q.y) < need) ok = false;
            }
            if (ok) {
              this.movers.push(m);
              placed = true;
            }
          }
        }
      }
    }

    // one boost ring per zone, just above the par line
    if (k >= 1) {
      const a0 = this.zoneTick[k] ?? 0;
      const a1 = this.zoneTick[k + 1] ?? a0;
      for (let tries = 0; tries < 30 && a1 - a0 > 20; tries++) {
        const i = a0 + Math.floor((a1 - a0 - 10) * (0.15 + R() * 0.7));
        const a = path[i]!;
        const b = path[i + 6]!;
        const y = a.y - (60 + R() * 40);
        if (y < -60 || y > VIEW_H - 40 || rectDistance(a.x, y) < BOOST_RADIUS + r + 6) continue;
        if (this.movers.some((m) => dist(m.x - a.x, m.y - y) < 90)) continue;
        if (parDistance(a.x, y) < BOOST_RADIUS + r + 3) continue;
        const len = dist(b.x - a.x, b.y - a.y) || 1;
        const dx = (b.x - a.x) / len;
        const dy = Math.min(0, (b.y - a.y) / len);
        const dl = dist(dx, dy) || 1;
        this.pickups.push({ x: a.x, y, kind: 'boost', dx: dx / dl, dy: dy / dl });
        break;
      }
    }

    // the zone's featured obstacle
    if (kind === 'gates') {
      // only this zone's hooks: earlier zones may already be under a player
      colourHooks(this.hooks, x0, x1, this.rng(k, 0xc010));
      const colours = colourTrace(this.course, this.parLog, { player: this.check, input: this.checkInput, i: this.checkIdx }, x1);
      const rel: Pt[] = [];
      for (let t = 0; t < colours.length; t++) rel[t] = path[t]!;
      this.gates.push(...placeGates(rel, colours, x0 + 500, x1 - 100, 2 + (k >= 8 ? 1 : 0), this.rng(k, 0x6a7e)));
    } else if (kind === 'flood') {
      this.floods.push(...placeFloods(path, x0 + 60, x1 - 60, 1000));
    }
  }

  /** The par input log so far (tests use it to check the city is solvable). */
  get par(): InputLog {
    return this.parLog;
  }
}

/** Plays a log through an endless city, building it as the run goes. */
export const runEndless = (e: Endless, log: InputLog, onTick?: (p: PlayerState) => void, power: Power | null = null): RunResult => {
  const p = newPlayer(e.course, power);
  const input: Input = { hold: false, choice: 'auto' };
  let i = 0;
  while (!p.dead && !p.finished) {
    e.ensure(p.x);
    const next = p.tick + 1;
    while (i < log.length && log[i]!.t <= next) {
      const ev = log[i++]!;
      input.hold = ev.hold;
      input.choice = ev.choice;
    }
    step(e.course, p, input);
    onTick?.(p);
  }
  return toResult(e.course, p);
};

/** Player positions every tick (for ghosts). */
export const traceEndless = (e: Endless, log: InputLog, power: Power | null = null): Pt[] => {
  const out: Pt[] = [{ x: START_X, y: newPlayer(e.course).y }];
  runEndless(e, log, (p) => out.push({ x: p.x, y: p.y }), power);
  return out;
};

