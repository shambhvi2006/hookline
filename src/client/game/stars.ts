// Your stars (mode levels + daily medals). The server keeps them inside Reddit; a local copy
// is kept too, so the Modes screen works offline and shows new stars at once.

import type { StarsResponse } from '../../shared/api';
import { read, write } from './storage';

const KEY = 'hookline:stars:v1';
type Local = { levels: Record<string, number>; daily: Record<string, number> };

const parse = (v: unknown): Local => {
  const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
  const num = (x: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (typeof x === 'object' && x !== null) for (const [k, n] of Object.entries(x)) if (typeof n === 'number') out[k] = Math.max(0, Math.min(3, n));
    return out;
  };
  return { levels: num(o.levels), daily: num(o.daily) };
};

const local: Local = parse(read(KEY));
/** server's daily-star total (it keeps every day; we only know recent ones locally) */
let serverDaily = 0;

const save = (): void => write(KEY, local);

export const levelStars = (mode: string, index: number): number => local.levels[`${mode}:${index}`] ?? 0;
export const packStars = (mode: string, n: number): number[] => Array.from({ length: n }, (_, i) => levelStars(mode, i));
export const totalStars = (): number => {
  const lv = Object.values(local.levels).reduce((a, b) => a + b, 0);
  const daily = Math.max(serverDaily, Object.values(local.daily).reduce((a, b) => a + b, 0));
  return lv + daily;
};

export const recordLevelStars = (mode: string, index: number, stars: number): void => {
  const k = `${mode}:${index}`;
  if (stars > (local.levels[k] ?? 0)) {
    local.levels[k] = stars;
    save();
  }
};
export const recordDailyStars = (day: string, stars: number): void => {
  if (stars > (local.daily[day] ?? 0)) {
    local.daily[day] = stars;
    save();
  }
};

/** Merge the server's stars in (keeping whichever is higher per level). */
export const loadStars = async (): Promise<void> => {
  try {
    const res = await fetch('/api/stars');
    if (!res.ok) return;
    const s = (await res.json()) as StarsResponse;
    if (s.type !== 'stars' || !s.saved) return;
    for (const [k, n] of Object.entries(s.levels)) if (n > (local.levels[k] ?? 0)) local.levels[k] = n;
    serverDaily = s.daily;
    save();
  } catch {
    // offline: local stars only
  }
};
