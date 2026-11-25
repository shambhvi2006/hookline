import type { LevelResponse } from '../../shared/api';
import { levelKey, parseLevel, starterLevel } from '../../shared/sim';
import type { InputLog, Level, ModeId } from '../../shared/sim';
import { isValidLog } from '../../shared/sim';
import { read, write } from './storage';

// What the Play scene is running, and the level being built. Kept at module level so a trip
// to the Creator / How-to / Leaderboard scenes comes back to the same level.

export type PlayTarget = { kind: 'daily' } | { kind: 'endless' } | { kind: 'weekly' } | { kind: 'mode'; mode: ModeId; index: number } | { kind: 'tutorial' } | { kind: 'level'; info: LevelResponse } | { kind: 'test'; level: Level };

let target: PlayTarget = { kind: 'daily' };
export const getTarget = (): PlayTarget => target;
export const setTarget = (t: PlayTarget): void => {
  target = t;
};

/** A clear only counts for the exact level it was made on (levelKey). */
export type Clear = { key: string; log: InputLog; ticks: number };
export type Draft = { level: Level; clear: Clear | null; name: string; published: { id: string; url: string | null } | null };

const DRAFT_KEY = 'hookline:draft:v1';

const parseDraft = (v: unknown): Draft | null => {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const level = parseLevel(o.level);
  if (!level) return null;
  const c = typeof o.clear === 'object' && o.clear !== null ? (o.clear as Record<string, unknown>) : null;
  const clear = c && typeof c.key === 'string' && isValidLog(c.log) && typeof c.ticks === 'number' ? { key: c.key, log: c.log, ticks: c.ticks } : null;
  return { level, clear, name: typeof o.name === 'string' ? o.name.slice(0, 40) : '', published: null };
};

let draft: Draft | null = null;

export const loadDraft = (): Draft => {
  draft ??= parseDraft(read(DRAFT_KEY)) ?? { level: starterLevel(), clear: null, name: '', published: null };
  return draft;
};

export const saveDraft = (d: Draft): void => {
  draft = d;
  write(DRAFT_KEY, { level: d.level, clear: d.clear, name: d.name });
};

export const isCleared = (d: Draft): boolean => d.clear !== null && d.clear.key === levelKey(d.level);

/** Called by Play when a test run finishes. */
export const recordClear = (level: Level, log: InputLog, ticks: number): void => {
  const d = loadDraft();
  if (levelKey(d.level) !== levelKey(level)) return;
  if (isCleared(d) && d.clear && d.clear.ticks <= ticks) return;
  saveDraft({ ...d, clear: { key: levelKey(level), log, ticks } });
};

/** Level id from the post this game was opened in; Play hands it to the Levels loader once. */
let bootLevel: string | null = null;
export const setBootLevel = (id: string | null): void => {
  bootLevel = id;
};
export const takeBootLevel = (): string | null => {
  const id = bootLevel;
  bootLevel = null;
  return id;
};
