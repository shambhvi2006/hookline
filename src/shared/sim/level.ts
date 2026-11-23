// Community levels: a small, grid-snapped description that players build by hand, and the
// conversion to the same Course the daily game runs on. Same sim, same replay checks.

import { VIEW_H } from './constants.ts';
import type { Course, Mover, Pickup } from './types.ts';

export const GRID = 20;
export const LEVEL_MIN_END = 1000;
export const LEVEL_MAX_END = 8000;
export const LEVEL_TOP = -300; // highest y you can place things at
export const LEVEL_BOTTOM = VIEW_H - 20; // lowest roof / thing
export const LEVEL_LIMITS = { hooks: 150, roofs: 80, spikes: 80, things: 80 } as const;
export const NAME_MIN = 3;
export const NAME_MAX = 40;

export type ThingKind = 'star' | 'boost' | 'ball' | 'drone' | 'birds' | 'fan';
export const THING_KINDS: readonly ThingKind[] = ['star', 'boost', 'ball', 'drone', 'birds', 'fan'];

export type LevelHook = { x: number; y: number; move: boolean };
/** A building: roof at y, from x to x + w, down to the street. */
export type LevelRoof = { x: number; y: number; w: number };
/** A spike strip (anywhere: on a roof, hanging, floating). */
export type LevelSpike = { x: number; y: number; w: number; h: number };
export type LevelThing = { kind: ThingKind; x: number; y: number };

export type Level = {
  v: 1;
  end: number;
  hooks: LevelHook[];
  roofs: LevelRoof[];
  spikes: LevelSpike[];
  things: LevelThing[];
};

/** A playable starter: the builder opens with this so "Test" works right away. */
export const starterLevel = (): Level => ({
  v: 1,
  end: 2000,
  hooks: [
    { x: 180, y: 120, move: false },
    { x: 400, y: 100, move: false },
    { x: 640, y: 100, move: false },
    { x: 880, y: 120, move: false },
    { x: 1120, y: 100, move: false },
    { x: 1360, y: 100, move: false },
    { x: 1600, y: 120, move: false },
    { x: 1840, y: 100, move: false },
  ],
  roofs: [
    { x: 760, y: 440, w: 160 },
    { x: 1460, y: 420, w: 140 },
  ],
  spikes: [],
  things: [{ kind: 'star', x: 1000, y: 240 }],
});

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const onGrid = (v: unknown): v is number => isInt(v) && v % GRID === 0;
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Validates untrusted level JSON (client drafts and server requests). Returns a clean copy or null. */
export const parseLevel = (raw: unknown): Level | null => {
  const o = obj(raw);
  if (!o || o.v !== 1) return null;
  const end = o.end;
  if (!onGrid(end) || end < LEVEL_MIN_END || end > LEVEL_MAX_END) return null;
  const inX = (x: unknown): x is number => onGrid(x) && x >= 0 && x <= end;
  const inY = (y: unknown): y is number => onGrid(y) && y >= LEVEL_TOP && y <= LEVEL_BOTTOM;
  const list = (v: unknown, max: number): Record<string, unknown>[] | null => {
    if (!Array.isArray(v) || v.length > max) return null;
    const out = v.map(obj);
    return out.every((x) => x !== null) ? (out as Record<string, unknown>[]) : null;
  };
  const hooksRaw = list(o.hooks, LEVEL_LIMITS.hooks);
  const roofsRaw = list(o.roofs, LEVEL_LIMITS.roofs);
  const spikesRaw = list(o.spikes, LEVEL_LIMITS.spikes);
  const thingsRaw = list(o.things, LEVEL_LIMITS.things);
  if (!hooksRaw || !roofsRaw || !spikesRaw || !thingsRaw) return null;

  const hooks: LevelHook[] = [];
  for (const h of hooksRaw) {
    if (!inX(h.x) || !inY(h.y) || typeof h.move !== 'boolean') return null;
    hooks.push({ x: h.x, y: h.y, move: h.move });
  }
  const roofs: LevelRoof[] = [];
  for (const r of roofsRaw) {
    if (!inX(r.x) || !inY(r.y) || !onGrid(r.w) || r.w < GRID || r.x + r.w > end + 400) return null;
    roofs.push({ x: r.x, y: r.y, w: r.w });
  }
  const spikes: LevelSpike[] = [];
  for (const s of spikesRaw) {
    if (!inX(s.x) || !inY(s.y) || !onGrid(s.w) || !onGrid(s.h) || s.w < GRID || s.h < GRID || s.w > 1000 || s.h > 900) return null;
    spikes.push({ x: s.x, y: s.y, w: s.w, h: s.h });
  }
  const things: LevelThing[] = [];
  for (const t of thingsRaw) {
    if (!THING_KINDS.includes(t.kind as ThingKind) || !inX(t.x) || !inY(t.y)) return null;
    things.push({ kind: t.kind as ThingKind, x: t.x, y: t.y });
  }
  return { v: 1, end, hooks, roofs, spikes, things };
};

/** Cleans up a level name; null if it is unusable. */
export const cleanName = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return s.length >= NAME_MIN && s.length <= NAME_MAX ? s : null;
};

const mover = (t: LevelThing, i: number): Mover | null => {
  const phase = (i % 7) * 0.9;
  switch (t.kind) {
    case 'ball': // hangs from 140 px above the spot you placed it
      return { kind: 'ball', x: t.x, y: t.y - 140, amp: 0.75, freq: 1.8, phase, len: 140 };
    case 'drone':
      return { kind: 'drone', x: t.x, y: t.y, amp: 70, freq: 1.6, phase, len: 0 };
    case 'birds':
      return { kind: 'birds', x: t.x, y: t.y, amp: 100, freq: 1.1, phase, len: 0 };
    case 'fan':
      return { kind: 'fan', x: t.x, y: t.y, amp: 0, freq: 2.6, phase, len: 36 };
    default:
      return null;
  }
};

/** The playable Course for a level. Deterministic: the server replays clears on this. */
export const levelCourse = (level: Level, name = 'Community level'): Course => {
  const hooks = [...level.hooks]
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((h, i) => ({ bx: h.x, y: h.y, amp: h.move ? 40 : 0, freq: h.move ? 1.4 : 0, phase: h.move ? (i % 5) * 1.3 : 0 }));
  const pickups: Pickup[] = level.things
    .filter((t) => t.kind === 'star' || t.kind === 'boost')
    .map((t) => (t.kind === 'star' ? { x: t.x, y: t.y, kind: 'star', dx: 0, dy: 0 } : { x: t.x, y: t.y, kind: 'boost', dx: 0.8, dy: -0.6 }));
  const movers = level.things.map(mover).filter((m): m is Mover => m !== null);
  return {
    seed: 0,
    worldId: 'neon-night',
    end: level.end,
    hooks,
    buildings: level.roofs.map((r) => ({ x: r.x, y: r.y, w: r.w, h: VIEW_H - r.y })),
    spikes: level.spikes.map((s) => ({ ...s })),
    splits: [],
    sections: [{ name, from: 0 }],
    twist: 'calm',
    gravity: 1,
    pickups,
    movers,
    winds: [],
    drops: [],
    events: [],
  };
};

/** Stable text form of a level: a clear only counts for the exact level it was made on. */
export const levelKey = (level: Level): string => JSON.stringify(level);
