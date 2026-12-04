import {
  AIR_DRAG,
  DT,
  FALL_MARGIN,
  GRAVITY,
  MAX_SPEED,
  MAX_TICKS,
  MIN_ROPE,
  PLAYER_RADIUS,
  RANGE,
  REEL_SPEED,
  ROOF_FRICTION,
  ROOF_JUMP_SPEED,
  ROOF_RUN_SPEED,
  START_VX,
  START_X,
  START_Y,
  VIEW_H,
} from './constants.ts';
import { clamp, dist, dsin } from './math.ts';
import { dropRect, moverDistance } from './movers.ts';
import { DASH_LIFT, DASH_RECHARGE, DASH_SPEED, DASH_WINDOW, SHIELD_BOUNCE, SHIELD_TICKS, jumpMult, jumpPush, powerCharges, ropeMult } from './powers.ts';
import type { Power } from './powers.ts';
import type { Course, DeathCause, Flood, Hook, HookOptions, Input, Pickup, PlayerState } from './types.ts';

export const hookX = (h: Hook, tick: number): number =>
  h.amp === 0 ? h.bx : h.bx + h.amp * dsin(tick * DT * h.freq + h.phase);

export const newPlayer = (course: Course, power: Power | null = null): PlayerState => ({
  tick: 0,
  x: START_X,
  y: START_Y,
  vx: START_VX,
  vy: 0,
  hook: -1,
  ropeLen: 0,
  onRoof: false,
  maxX: START_X,
  dead: null,
  finished: false,
  splitTicks: course.splits.map(() => -1),
  picked: [],
  stars: 0,
  dropTicks: course.drops.map(() => -1),
  power,
  charges: powerCharges(power),
  invuln: 0,
  held: false,
  dashes: 0,
  saves: 0,
  color: -1,
  floodTicks: (course.floods ?? []).map(() => -1),
  paints: 0,
  cats: 0,
  pressTick: -1000,
  lastHold: false,
  releaseTick: -1000,
  noGrab: false,
  cool: 0,
});

/**
 * A roof hop needs a fresh press, on the roof or at most this many ticks (0.1 s) before landing.
 * Still holding from earlier (waiting for the next hook) never hops: you run along the roof and
 * grab the first hook that comes into reach, so the same input always does the same thing.
 */
export const HOP_BUFFER = 12;

export const GATE_W = 12;
export const PAINT_RADIUS = 10;
export const CAT_RADIUS = 14;
const pickupRadius = (k: Pickup['kind']): number => (k === 'star' ? STAR_RADIUS : k === 'boost' ? BOOST_RADIUS : k === 'paint' ? PAINT_RADIUS : CAT_RADIUS);

/** Water surface y of a flood for a player who entered at `enter` (-1 = not yet). */
export const floodLevel = (f: Flood, enter: number, tick: number): number =>
  enter < 0 ? VIEW_H + FALL_MARGIN : Math.max(f.top, VIEW_H + FALL_MARGIN - (tick - enter) * DT * f.rise);

/** Grab range for this player (the rope power reaches farther). */
export const rangeOf = (p: PlayerState): number => RANGE * ropeMult(p.power ?? null);

export const STAR_RADIUS = 12;
export const BOOST_RADIUS = 20;
export const BOOST_SPEED = 380; // added along the ring's direction
export const STAR_BONUS_TICKS = 60; // each star takes 0.5 s off your time

/**
 * Up to three reachable hooks (SPEC §2):
 * - auto: the prototype's targeting (nearest, with a bonus for hooks ahead)
 * - high: the highest reachable hook ahead (bigger, slower arc)
 * - far:  the farthest reachable hook (flatter, faster line)
 * When fewer hooks are reachable, the missing options fall back to `auto`.
 */
export const hookOptions = (course: Course, p: PlayerState, tick: number = p.tick): HookOptions => {
  let auto = -1;
  let autoScore = Infinity;
  let high = -1;
  let highY = Infinity;
  let far = -1;
  let farX = -Infinity;
  const hooks = course.hooks;
  const range = rangeOf(p);
  for (let i = 0; i < hooks.length; i++) {
    const h = hooks[i]!;
    const hx = hookX(h, tick);
    if (hx < p.x - 25 || hx > p.x + range) continue;
    const d = dist(hx - p.x, h.y - p.y);
    if (d >= range || h.y >= p.y + 40) continue;
    const score = d - (hx > p.x + 20 ? 60 : 0);
    if (score < autoScore) {
      autoScore = score;
      auto = i;
    }
    if (hx > p.x + 20) {
      if (h.y < highY) {
        highY = h.y;
        high = i;
      }
      if (hx > farX) {
        farX = hx;
        far = i;
      }
    }
  }
  return { auto, high: high === -1 ? auto : high, far: far === -1 ? auto : far };
};

/** Advance one fixed tick. Mutates and returns `p`. Pure function of (course, p, input). */
export const step = (course: Course, p: PlayerState, input: Input): PlayerState => {
  if (p.dead || p.finished) return p;
  p.tick++;
  const tick = p.tick;
  const fresh = input.hold && !p.lastHold;
  if (fresh) p.pressTick = tick;
  if (!input.hold && p.lastHold) p.releaseTick = tick;
  p.lastHold = input.hold;
  if (!input.hold) p.noGrab = false;

  const power = p.power ?? null;
  if (power) {
    // dash: a fresh press in mid-air that is a quick second tap after letting go, or that has
    // nothing to grab. The press is spent on the dash (no grab until you let go again).
    if (power.id === 'dash' && fresh && p.hook === -1 && !p.onRoof && p.charges > 0) {
      const quick = tick - p.releaseTick <= DASH_WINDOW;
      if (quick || course.hooks[hookOptions(course, p, tick)[input.choice]] === undefined) {
        p.charges--;
        p.dashes++;
        p.vx = Math.max(p.vx, 0) + DASH_SPEED;
        p.vy = Math.min(p.vy, -DASH_LIFT);
        p.noGrab = true;
      }
    }
    // super jump: a fresh press on a roof always hops, even with a hook in reach
    // (keep holding and you grab on the way up)
    if (power.id === 'jump' && p.onRoof && p.hook === -1 && tick - p.pressTick <= HOP_BUFFER && input.hold) {
      p.vy = -ROOF_JUMP_SPEED * jumpMult(power);
      p.vx += jumpPush(power);
      p.noGrab = true;
    }
    // dash charges also come back in the air, one every DASH_RECHARGE ticks
    if (power.id === 'dash') {
      if (p.charges < powerCharges(power)) {
        if (++p.cool >= DASH_RECHARGE) {
          p.charges++;
          p.cool = 0;
        }
      } else p.cool = 0;
    }
    p.held = input.hold;
    if (p.invuln > 0) p.invuln--;
  }

  if (input.hold && p.hook === -1 && !p.noGrab) {
    const opts = hookOptions(course, p, tick);
    const idx = opts[input.choice];
    const h = course.hooks[idx];
    if (h) {
      p.hook = idx;
      p.ropeLen = dist(p.x - hookX(h, tick), p.y - h.y);
      if (h.color !== undefined) p.color = h.color;
    }
  }
  if (!input.hold && p.hook !== -1) p.hook = -1;
  // On a roof with nothing in reach, pressing hops: keep holding and you grab the first hook
  // that comes into range on the way up. Lets you get back to swinging after a slide.
  if (input.hold && p.hook === -1 && p.onRoof && tick - p.pressTick <= HOP_BUFFER && power?.id !== 'jump') {
    p.vy = -ROOF_JUMP_SPEED * jumpMult(power);
  }
  const safe = p.invuln > 0;
  const wasOnRoof = p.onRoof;

  p.vy += GRAVITY * course.gravity * DT;
  for (const w of course.winds) {
    if (p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y && p.y <= w.y + w.h) {
      p.vx += w.ax * DT;
      p.vy += w.ay * DT;
    }
  }
  const sp = dist(p.vx, p.vy);
  if (sp > MAX_SPEED) {
    p.vx *= MAX_SPEED / sp;
    p.vy *= MAX_SPEED / sp;
  }
  const prevY = p.y;
  p.x += p.vx * DT;
  p.y += p.vy * DT;

  const hook = course.hooks[p.hook];
  if (hook) {
    p.ropeLen = Math.max(MIN_ROPE, p.ropeLen - REEL_SPEED * DT);
    const hx = hookX(hook, tick);
    const dx = p.x - hx;
    const dy = p.y - hook.y;
    const d = dist(dx, dy);
    if (d > p.ropeLen) {
      // rope only pulls: project back onto the circle and remove outward velocity
      const nx = dx / d;
      const ny = dy / d;
      p.x = hx + nx * p.ropeLen;
      p.y = hook.y + ny * p.ropeLen;
      const vr = p.vx * nx + p.vy * ny;
      if (vr > 0) {
        p.vx -= vr * nx;
        p.vy -= vr * ny;
      }
    }
  }
  p.vx *= 1 - AIR_DRAG * DT;

  // buildings: land on roofs, die on walls
  const r = PLAYER_RADIUS;
  p.onRoof = false;
  for (const b of course.buildings) {
    const cx = clamp(p.x, b.x, b.x + b.w);
    const cy = clamp(p.y, b.y, b.y + b.h);
    if (dist(p.x - cx, p.y - cy) >= r) continue;
    const cameFromAbove = prevY + r <= b.y + 0.5 && p.vy >= 0 && p.x >= b.x && p.x <= b.x + b.w;
    if (cameFromAbove || safe) {
      // (a shield save pops you up onto the roof instead of into the wall)
      p.y = b.y - r;
      p.vy = Math.min(0, p.vy);
      if (cameFromAbove) p.vy = 0;
      p.vx = Math.max(ROOF_RUN_SPEED, p.vx * (1 - ROOF_FRICTION * DT));
      p.onRoof = true;
    } else {
      p.dead = 'wall';
    }
  }
  if (power?.id === 'dash' && p.onRoof && !wasOnRoof) p.charges = powerCharges(power);

  if (p.x > p.maxX) p.maxX = p.x;
  for (let i = 0; i < course.splits.length; i++) {
    if (p.splitTicks[i] === -1 && p.x >= course.splits[i]!) p.splitTicks[i] = tick;
  }
  if (!p.dead && p.y > VIEW_H + FALL_MARGIN) p.dead = 'fell';
  if (!p.dead) {
    for (const s of course.spikes) {
      const cx = clamp(p.x, s.x, s.x + s.w);
      const cy = clamp(p.y, s.y, s.y + s.h);
      if (dist(p.x - cx, p.y - cy) < r && !safe) {
        p.dead = 'spiked';
        break;
      }
    }
  }
  // pickups
  for (let i = 0; i < course.pickups.length; i++) {
    const k = course.pickups[i]!;
    const reach = pickupRadius(k.kind) + r;
    if (Math.abs(p.x - k.x) > reach || Math.abs(p.y - k.y) > reach) continue;
    if (dist(p.x - k.x, p.y - k.y) >= reach || p.picked.includes(i)) continue;
    p.picked.push(i);
    if (k.kind === 'star') p.stars++;
    else if (k.kind === 'paint') p.paints++;
    else if (k.kind === 'cat') p.cats++;
    else {
      p.vx += k.dx * BOOST_SPEED;
      p.vy += k.dy * BOOST_SPEED;
    }
  }
  // moving hazards
  if (!p.dead) {
    for (const m of course.movers) {
      if (Math.abs(m.x - p.x) > m.len + m.amp + 60) continue;
      if (!safe && moverDistance(m, tick, p.x, p.y) < r) {
        p.dead = 'hit';
        break;
      }
    }
  }
  // falling billboards
  for (let i = 0; i < course.drops.length; i++) {
    const d = course.drops[i]!;
    if ((p.dropTicks[i] ?? -1) === -1 && p.x >= d.trigger) p.dropTicks[i] = tick;
    if (p.dead) continue;
    const rect = dropRect(d, p.dropTicks[i] ?? -1, tick);
    const cx = clamp(p.x, rect.x, rect.x + rect.w);
    const cy = clamp(p.y, rect.y, rect.y + rect.h);
    if (!safe && dist(p.x - cx, p.y - cy) < r) p.dead = 'crushed';
  }
  // colour gates: only your colour gets through
  if (!p.dead && !safe && course.gates) {
    for (const g of course.gates) {
      if (Math.abs(p.x - (g.x + GATE_W / 2)) >= r + GATE_W / 2 || p.y < g.y - r || p.y > g.y + g.h + r) continue;
      if (p.color !== g.color) {
        p.dead = 'gate';
        break;
      }
    }
  }
  // floods: the water rises once you're in
  if (course.floods) {
    for (let i = 0; i < course.floods.length; i++) {
      const f = course.floods[i]!;
      if ((p.floodTicks[i] ?? -1) === -1 && p.x >= f.x0) p.floodTicks[i] = tick;
      if (p.dead || safe || p.x < f.x0 || p.x > f.x1) continue;
      if (p.y + r > floodLevel(f, p.floodTicks[i] ?? -1, tick)) p.dead = 'drowned';
    }
  }
  if (p.dead && power?.id === 'shield' && p.charges > 0) save(p, p.dead);
  if (!p.dead && p.x >= course.end) p.finished = true;
  if (!p.dead && !p.finished && tick >= (course.maxTicks ?? MAX_TICKS)) p.dead = 'timeout';
  return p;
};

/** Shield: survive the hit, bounce up and stay safe for a moment. */
const save = (p: PlayerState, cause: DeathCause): void => {
  p.charges--;
  p.saves++;
  p.dead = null;
  p.invuln = SHIELD_TICKS;
  p.hook = -1;
  p.vy = -SHIELD_BOUNCE;
  p.vx = Math.max(ROOF_RUN_SPEED, Math.abs(p.vx) * 0.6);
  if (cause === 'fell') p.y = VIEW_H + FALL_MARGIN - 1;
  if (cause === 'drowned') p.y -= 30;
};
