// The practice run: a short hand-made level that teaches by doing. The client's coach slows
// time and prompts at the right moments (coachPrompt); the tips appear as you reach them.

import type { Level } from './level.ts';
import { hookOptions } from './step.ts';
import { wantsGrab, wantsRelease } from './solver.ts';
import type { Course, PlayerState } from './types.ts';

export const TUTORIAL_LEVEL: Level = {
  v: 1,
  end: 3000,
  hooks: [
    { x: 180, y: 120, move: false },
    { x: 400, y: 120, move: false },
    { x: 620, y: 120, move: false },
    { x: 840, y: 120, move: false },
    // a wide roof to land on; the next hook is out of reach from it, so you hop
    { x: 1400, y: 160, move: false },
    { x: 1620, y: 120, move: false },
    { x: 1840, y: 120, move: false },
    { x: 2060, y: 120, move: false },
    { x: 2280, y: 120, move: false },
    { x: 2500, y: 120, move: false },
    { x: 2720, y: 120, move: false },
  ],
  roofs: [
    { x: 960, y: 440, w: 360 },
    { x: 1860, y: 460, w: 260 },
  ],
  spikes: [{ x: 1860, y: 440, w: 260, h: 20 }],
  things: [
    { kind: 'star', x: 2400, y: 260 },
    { kind: 'boost', x: 2600, y: 220 },
  ],
};

/** Tips shown as the player reaches each x. */
export const TUTORIAL_TIPS: readonly { x: number; text: string }[] = [
  { x: 0, text: 'Hold anywhere to grab the glowing hook' },
  { x: 300, text: 'Let go on the upswing to fly forward' },
  { x: 900, text: 'Rooftops are safe: land on them' },
  { x: 1340, text: 'Red spikes and walls end your run' },
  { x: 2250, text: 'Grab ★ stars: each one is −0.5 s' },
  { x: 2550, text: 'Rings give you a boost. Finish line ahead!' },
];

export type Prompt = 'hold' | 'release' | 'hop' | null;

/** What the coach wants the player to do on the next tick (given what they're doing now). */
export const coachPrompt = (course: Course, p: PlayerState, holding: boolean): Prompt => {
  if (p.dead || p.finished) return null;
  if (p.hook !== -1) return holding && wantsRelease(course, p, 0.75) ? 'release' : null;
  if (p.onRoof) return !holding && hookOptions(course, p, p.tick + 1).auto === -1 ? 'hop' : null;
  return !holding && wantsGrab(course, p) ? 'hold' : null;
};
