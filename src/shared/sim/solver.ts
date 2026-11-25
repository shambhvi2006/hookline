import { hookOptions, hookX, newPlayer, step } from './step.ts';
import { dsin } from './math.ts';
import { toResult } from './replay.ts';
import type { Choice, Course, Input, InputLog, PlayerState, RunResult } from './types.ts';

/**
 * Solver bot: the prototype's swing policy plus a depth-first search over, at every grab,
 * which hook to take (auto / far / high), how long to wait before grabbing, and how late
 * to release. Dead ends backtrack to the previous grab. Deterministic.
 *
 * generateCourse builds the skyline around the solver's path, so the solver must give the
 * same answer on every JS engine: exact math only (no Math.atan2/sin/cos).
 */

const HALF_PI = 1.5707963267948966;
const RELEASE_ANGLES = [0.75, 0.95, 0.55, 1.15, 0.35] as const;
const GRAB_WAITS = [0, 10] as const;
const CHOICE_ORDER: readonly Choice[] = ['auto', 'far', 'high'];
const MAX_FREE_TICKS = 600; // stuck on a roof with nothing to grab

type Branch = { choice: Choice; hook: number; wait: number; release: number };

const clonePlayer = (p: PlayerState): PlayerState => ({ ...p, splitTicks: [...p.splitTicks], picked: [...p.picked], dropTicks: [...p.dropTicks], floodTicks: [...p.floodTicks] });

/** Whether the prototype policy wants to grab now (only called while not attached). */
export const wantsGrab = (course: Course, p: PlayerState): boolean => {
  const tick = p.tick + 1;
  const h = course.hooks[hookOptions(course, p, tick).auto];
  if (!h) return false;
  const hx = hookX(h, tick);
  return hx > p.x + 30 && (p.vy > 60 || p.y > h.y + 150);
};

/** Whether the policy releases now (only called while attached). */
export const wantsRelease = (course: Course, p: PlayerState, angle: number): boolean => {
  const h = course.hooks[p.hook];
  if (!h) return true;
  const hx = hookX(h, p.tick + 1);
  // atan2(dx, dy) > angle (angle in (0, PI/2)), via a cross product: exact on every engine
  const dx = p.x - hx;
  const dy = p.y - h.y;
  if (p.vy < 0 && dx > 0 && dx * dsin(angle + HALF_PI) - dy * dsin(angle) > 0) return true;
  if (p.vx * p.vx + p.vy * p.vy < 40 * 40 && p.ropeLen <= 71) return true; // dangling: give up the swing
  return p.vy < -380 && p.x > hx;
};

class LogBuilder {
  events: InputLog = [];
  private hold: boolean;
  private choice: Choice;

  constructor(prev: Input = { hold: false, choice: 'auto' }) {
    this.hold = prev.hold;
    this.choice = prev.choice;
  }

  push(tick: number, input: Input): void {
    if (input.hold === this.hold && (!input.hold || input.choice === this.choice)) return;
    this.hold = input.hold;
    this.choice = input.choice;
    this.events.push({ t: tick, hold: input.hold, choice: input.choice });
  }
  mark(): { n: number; hold: boolean; choice: Choice } {
    return { n: this.events.length, hold: this.hold, choice: this.choice };
  }
  reset(m: { n: number; hold: boolean; choice: Choice }): void {
    this.events.length = m.n;
    this.hold = m.hold;
    this.choice = m.choice;
  }
}

export type SolveResult = { solved: boolean; log: InputLog; result: RunResult; stepsUsed: number };

export const solve = (course: Course, budget = 400_000): SolveResult => {
  const r = solveFrom(course, newPlayer(course), { hold: false, choice: 'auto' }, budget);
  return { solved: r.solved, log: r.log, result: r.result, stepsUsed: r.stepsUsed };
};

export type SolveFromResult = SolveResult & { end: PlayerState | null };

/**
 * Same search, started from any state (endless mode continues the par line stretch by
 * stretch). `prev` is the input in effect before start.tick + 1; the returned log holds
 * only the new events. If the start state is swinging, the first choice is when to let go.
 */
export const solveFrom = (course: Course, start0: PlayerState, prev: Input, budget = 400_000): SolveFromResult => {
  const log = new LogBuilder(prev);
  let steps = 0;
  let best: PlayerState = clonePlayer(start0);

  const advance = (p: PlayerState, input: Input): void => {
    log.push(p.tick + 1, input);
    step(course, p, input);
    steps++;
    if (p.maxX > best.maxX) best = clonePlayer(p);
  };

  /** Free flight until the policy wants to grab. Returns false if the run ended. */
  const flyToDecision = (p: PlayerState): boolean => {
    let free = 0;
    while (!p.dead && !p.finished) {
      if (wantsGrab(course, p)) return true;
      if (++free > MAX_FREE_TICKS) {
        p.dead = 'timeout';
        return false;
      }
      advance(p, { hold: false, choice: 'auto' });
    }
    return false;
  };

  const branchesAt = (p: PlayerState): Branch[] => {
    const out: Branch[] = [];
    for (const wait of GRAB_WAITS) {
      const seen = new Set<number>();
      for (const choice of CHOICE_ORDER) {
        const hook = hookOptions(course, p, p.tick + 1)[choice];
        if (hook === -1 || seen.has(hook)) continue;
        seen.add(hook);
        for (const release of RELEASE_ANGLES) out.push({ choice, hook, wait, release });
      }
    }
    return out;
  };

  /** p is at a grab decision point. Returns the finished player, or null. */
  const search = (p0: PlayerState): PlayerState | null => {
    for (const b of branchesAt(p0)) {
      if (steps > budget) return null;
      const mark = log.mark();
      const p = clonePlayer(p0);
      for (let i = 0; i < b.wait && !p.dead && !p.finished; i++) advance(p, { hold: false, choice: 'auto' });
      // hold until attached (the grab can miss if the hook moved out of reach while waiting)
      let held = 0;
      while (!p.dead && !p.finished && (p.hook === -1 || !wantsRelease(course, p, b.release))) {
        if (p.hook === -1 && held > 0) break;
        advance(p, { hold: true, choice: b.choice });
        held++;
      }
      if (p.finished) return p;
      if (!p.dead && p.hook !== -1) advance(p, { hold: false, choice: b.choice });
      if (p.finished) return p;
      if (!p.dead && p.hook === -1 && held > 0 && flyToDecision(p)) {
        const done = search(p);
        if (done) return done;
      } else if (p.finished) {
        return p;
      }
      log.reset(mark);
    }
    return null;
  };

  /** Started mid-swing: try each release angle, then carry on as usual. */
  const fromSwing = (p0: PlayerState): PlayerState | null => {
    for (const release of RELEASE_ANGLES) {
      if (steps > budget) return null;
      const mark = log.mark();
      const p = clonePlayer(p0);
      while (!p.dead && !p.finished && p.hook !== -1 && !wantsRelease(course, p, release)) advance(p, { hold: true, choice: prev.choice });
      if (p.finished) return p;
      if (!p.dead && p.hook !== -1) advance(p, { hold: false, choice: prev.choice });
      if (p.finished) return p;
      if (!p.dead && flyToDecision(p)) {
        const done = search(p);
        if (done) return done;
      } else if (p.finished) return p;
      log.reset(mark);
    }
    return null;
  };

  const start = clonePlayer(start0);
  let done: PlayerState | null = null;
  if (start.hook !== -1 && prev.hold) done = fromSwing(start);
  else if (flyToDecision(start)) done = search(start);
  else if (start.finished) done = start;

  if (done) return { solved: true, log: log.events, result: toResult(course, done), stepsUsed: steps, end: done };
  return { solved: false, log: [], result: toResult(course, best), stepsUsed: steps, end: null };
};
