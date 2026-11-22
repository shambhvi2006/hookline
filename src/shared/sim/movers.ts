import { DT, GRAVITY, VIEW_H } from './constants.ts';
import { clamp, dist, dsin } from './math.ts';
import type { Drop, Mover } from './types.ts';

// Positions of moving things as pure functions of the tick (exact math only).

const HALF_PI = 1.5707963267948966;
const dcos = (x: number): number => dsin(x + HALF_PI);

export const MOVER_RADIUS: Record<Mover['kind'], number> = { ball: 14, drone: 11, birds: 13, fan: 5 };

/** Centre of the hazard (ball, drone, flock) or the fan hub. */
export const moverPos = (m: Mover, tick: number): { x: number; y: number } => {
  const a = tick * DT * m.freq + m.phase;
  switch (m.kind) {
    case 'ball': {
      const th = m.amp * dsin(a);
      return { x: m.x + m.len * dsin(th), y: m.y + m.len * dcos(th) };
    }
    case 'drone':
      return { x: m.x, y: m.y + m.amp * dsin(a) };
    case 'birds':
      return { x: m.x + m.amp * dsin(a), y: m.y + 10 * dsin(2 * a) };
    case 'fan':
      return { x: m.x, y: m.y };
  }
};

/** Fan blade angle (radians). */
export const fanAngle = (m: Mover, tick: number): number => tick * DT * m.freq + m.phase;

/** Distance from (px, py) to the hazard's surface (negative = overlapping). */
export const moverDistance = (m: Mover, tick: number, px: number, py: number): number => {
  if (m.kind === 'fan') {
    const a = fanAngle(m, tick);
    const ux = dcos(a);
    const uy = dsin(a);
    const t = clamp((px - m.x) * ux + (py - m.y) * uy, -m.len, m.len);
    return dist(px - (m.x + ux * t), py - (m.y + uy * t)) - MOVER_RADIUS.fan;
  }
  const c = moverPos(m, tick);
  return dist(px - c.x, py - c.y) - MOVER_RADIUS[m.kind];
};

/** Current rect of a drop; `trigTick` = -1 while it still hangs. Stops on the street. */
export const dropRect = (d: Drop, trigTick: number, tick: number): { x: number; y: number; w: number; h: number } => {
  if (trigTick < 0) return d;
  const s = (tick - trigTick) * DT;
  const y = Math.min(d.y + 0.5 * GRAVITY * s * s, VIEW_H - d.h);
  return { x: d.x, y, w: d.w, h: d.h };
};
