import type { Power } from './powers.ts';

export type Choice = 'auto' | 'high' | 'far';

export type Input = { hold: boolean; choice: Choice };

/** A hook. Moving hooks oscillate horizontally: x = bx + amp * sin(t * freq + phase). */
export type Hook = { bx: number; y: number; amp: number; freq: number; phase: number; /** colour hook (0–2): grabbing it sets your colour */ color?: number };

/** Axis-aligned rectangle; y grows downward. */
export type Rect = { x: number; y: number; w: number; h: number };

export type Section = { name: string; from: number }; // from = fraction of COURSE_END

/**
 * star: collect for -0.5 s; boost: one-time push along (dx, dy) (unit vector);
 * paint: a dot of a Skywriter shape; cat: a stranded cat to rescue (Flood). Paint and cats only count.
 */
export type Pickup = { x: number; y: number; kind: 'star' | 'boost' | 'paint' | 'cat'; dx: number; dy: number };

/** Colour gate: a glowing wall at x (GATE_W wide) from y to y + h. Pass only in its colour (0–2). */
export type Gate = { x: number; y: number; h: number; color: number };

/** Flood: between x0 and x1 the water rises from the street (rise px/s) once you enter, up to y = top. */
export type Flood = { x0: number; x1: number; rise: number; top: number };

/**
 * Moving hazards; positions are pure functions of the tick (see movers.ts).
 * ball: wrecking ball hanging from (x, y) on a chain of `len`, swinging `amp` radians
 * drone: patrol drone bobbing vertically around (x, y) by `amp`
 * birds: flock sweeping horizontally around (x, y) by `amp`
 * fan: spinning blade of half-length `len` around (x, y)
 */
export type MoverKind = 'ball' | 'drone' | 'birds' | 'fan';
export type Mover = { kind: MoverKind; x: number; y: number; amp: number; freq: number; phase: number; len: number };

/** Wind zone: constant acceleration (px/s²) while inside the rect. */
export type Wind = { x: number; y: number; w: number; h: number; ax: number; ay: number };

/** A billboard that breaks loose and falls when the player passes `trigger` (x). */
export type Drop = { x: number; y: number; w: number; h: number; trigger: number };

/** Purely visual surprises, fired when the player passes `x`. */
export type VisualEvent = { kind: 'fireworks' | 'train' | 'searchlight'; x: number };

/** Rule of the day. Physics twists are applied inside the sim so replays stay exact. */
export type Twist = 'calm' | 'windy' | 'low-gravity' | 'blackout' | 'rush-hour' | 'star-shower';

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
  twist: Twist;
  gravity: number; // multiplier on GRAVITY
  pickups: readonly Pickup[];
  movers: readonly Mover[];
  winds: readonly Wind[];
  drops: readonly Drop[];
  events: readonly VisualEvent[];
  /** Time limit in ticks (default MAX_TICKS). Endless runs get longer. */
  maxTicks?: number;
  gates?: readonly Gate[];
  floods?: readonly Flood[];
};

export type DeathCause = 'fell' | 'spiked' | 'wall' | 'hit' | 'crushed' | 'gate' | 'drowned' | 'timeout';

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
  /** indices of pickups taken, in order */
  picked: number[];
  stars: number;
  /** tick at which each drop was triggered (-1 = not yet) */
  dropTicks: number[];
  /** the run's power (null = none) */
  power: Power | null;
  /** dash charges left, or shield hits left */
  charges: number;
  /** ticks of shield safety left */
  invuln: number;
  /** hold on the previous tick (a dash fires on a fresh press) */
  held: boolean;
  /** dashes used and shield saves so far (the client plays sounds on changes) */
  dashes: number;
  saves: number;
  /** your colour (0–2) from the last colour hook grabbed, -1 = none */
  color: number;
  /** tick you entered each flood (-1 = not yet) */
  floodTicks: number[];
  paints: number;
  cats: number;
  /** tick of the last fresh press (hold after no hold); a roof hop needs one, see HOP_BUFFER */
  pressTick: number;
  /** hold on the previous tick, for every run (`held` is only kept with a power) */
  lastHold: boolean;
  /** tick of the last let-go (an Air Dash fires on a quick second tap) */
  releaseTick: number;
  /** this press was spent on a dash or super jump: no grab until you let go */
  noGrab: boolean;
  /** ticks toward the next dash charge (dash power only) */
  cool: number;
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
  stars: number;
  /** finish time minus star bonuses; what the leaderboard ranks (finishers only) */
  scoreTicks: number | null;
  /** Skywriter dots painted and Flood cats saved */
  paints: number;
  cats: number;
};
