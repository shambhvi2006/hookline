export type Choice = 'auto' | 'high' | 'far';

export type Input = { hold: boolean; choice: Choice };

/** A hook. Moving hooks oscillate horizontally: x = bx + amp * sin(t * freq + phase). */
export type Hook = { bx: number; y: number; amp: number; freq: number; phase: number };

/** Axis-aligned rectangle; y grows downward. */
export type Rect = { x: number; y: number; w: number; h: number };

export type Section = { name: string; from: number }; // from = fraction of COURSE_END

export type Course = {
  seed: number;
  worldId: string;
  end: number; // finish x
  hooks: readonly Hook[];
  /** Rooftops are safe to land on; touching a wall side kills. */
  buildings: readonly Rect[];
  /** Touching any part kills. */
  spikes: readonly Rect[];
  splits: readonly number[]; // x of split gates
  sections: readonly Section[];
};

export type DeathCause = 'fell' | 'spiked' | 'wall' | 'timeout';

export type PlayerState = {
  tick: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** index into course.hooks, or -1 when not attached */
  hook: number;
  ropeLen: number;
  onRoof: boolean;
  maxX: number;
  dead: DeathCause | null;
  finished: boolean;
  /** tick at which each split gate was crossed (-1 = not yet) */
  splitTicks: number[];
};

/** One entry per input *change*. Ticks must be strictly increasing. */
export type InputEvent = { t: number; hold: boolean; choice: Choice };
export type InputLog = InputEvent[];

export type HookOptions = { auto: number; high: number; far: number }; // -1 = none

export type RunResult = {
  finished: boolean;
  /** ticks until finish or death */
  ticks: number;
  maxX: number;
  deathX: number | null;
  deathCause: DeathCause | null;
  deathSection: string | null;
  splitTicks: number[];
};
