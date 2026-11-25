import { MAX_TICKS } from './constants.ts';
import { prototypeCourse, sectionAt } from './course.ts';
import { STAR_BONUS_TICKS, newPlayer, step } from './step.ts';
import type { Power } from './powers.ts';
import type { Choice, Course, Input, InputLog, PlayerState, RunResult } from './types.ts';

const CHOICES: readonly Choice[] = ['auto', 'high', 'far'];

/**
 * Builds an input log while a run is played. Call `input(tick, hold, choice)` with the
 * input that will be applied on tick `tick` (i.e. player.tick + 1 before calling step).
 */
export class InputRecorder {
  readonly log: InputLog = [];
  private hold = false;
  private choice: Choice = 'auto';

  record(tick: number, hold: boolean, choice: Choice): void {
    if (hold === this.hold && (!hold || choice === this.choice)) return;
    this.hold = hold;
    this.choice = choice;
    this.log.push({ t: tick, hold, choice });
  }
}

/** Validates shape and ordering; rejects anything a real client could not produce. */
export const isValidLog = (log: unknown, maxTicks = MAX_TICKS): log is InputLog => {
  if (!Array.isArray(log) || log.length > 20000) return false;
  let last = 0;
  for (const e of log) {
    if (typeof e !== 'object' || e === null) return false;
    const { t, hold, choice } = e as Record<string, unknown>;
    if (typeof t !== 'number' || !Number.isInteger(t) || t <= last || t > maxTicks) return false;
    if (typeof hold !== 'boolean') return false;
    if (typeof choice !== 'string' || !CHOICES.includes(choice as Choice)) return false;
    last = t;
  }
  return true;
};

export const toResult = (course: Course, p: PlayerState): RunResult => ({
  finished: p.finished,
  ticks: p.tick,
  maxX: p.maxX,
  deathX: p.dead ? p.x : null,
  deathCause: p.dead,
  deathSection: p.dead ? sectionAt(course, p.x) : null,
  splitTicks: [...p.splitTicks],
  stars: p.stars,
  scoreTicks: p.finished ? p.tick - p.stars * STAR_BONUS_TICKS : null,
  paints: p.paints,
  cats: p.cats,
});

/** Re-runs a log against a course. Identical inputs always give an identical result. */
export const replayCourse = (course: Course, log: InputLog, power: Power | null = null): RunResult => {
  const p = newPlayer(course, power);
  const input: Input = { hold: false, choice: 'auto' };
  let i = 0;
  while (!p.dead && !p.finished) {
    const next = p.tick + 1;
    while (i < log.length && log[i]!.t <= next) {
      const e = log[i++]!;
      input.hold = e.hold;
      input.choice = e.choice;
    }
    step(course, p, input);
  }
  return toResult(course, p);
};

/** Replays a log and returns the player position every `every` ticks (for paths and ghosts). */
export const trace = (course: Course, log: InputLog, every = 1, power: Power | null = null): { x: number; y: number }[] => {
  const p = newPlayer(course, power);
  const input: Input = { hold: false, choice: 'auto' };
  const out = [{ x: p.x, y: p.y }];
  let i = 0;
  while (!p.dead && !p.finished) {
    const next = p.tick + 1;
    while (i < log.length && log[i]!.t <= next) {
      const e = log[i++]!;
      input.hold = e.hold;
      input.choice = e.choice;
    }
    step(course, p, input);
    if (p.tick % every === 0) out.push({ x: p.x, y: p.y });
  }
  return out;
};

/** replay(seed, worldId, inputLog) from the Phase 1 spec. Uses the prototype generator until Phase 2. */
export const replay = (seed: number, worldId: string, log: InputLog): RunResult =>
  replayCourse(prototypeCourse(seed, worldId), log);
